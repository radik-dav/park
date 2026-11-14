use crate::overview::{OctreeNode, POINT_CLOUD_OVERVIEW_POINT_BUDGET, subdivide};

pub const LOD_NODE_SAMPLE_CAP: usize = 4096;

pub struct LodNode {
    pub center: [f32; 3],
    pub half_size: f32,
    pub offset: usize,
    pub point_count: usize,
    pub render_point_count: usize,
    pub subtree_point_count: usize,
    pub children: Vec<usize>,
}

pub struct LodBuild {
    pub positions: Vec<f32>,
    pub nodes: Vec<LodNode>,
}

struct ConvertedNode {
    center: [f32; 3],
    half_size: f32,
    owned_indices: Vec<u32>,
    render_point_count: usize,
    subtree_point_count: usize,
    children: Vec<ConvertedNode>,
}

pub(crate) fn refine_early_terminals(node: &mut OctreeNode, positions: &[f32], depth: u32) {
    if node.children.is_some() {
        if let Some(children) = node.children.as_mut() {
            for child in children.iter_mut() {
                refine_early_terminals(child, positions, depth + 1);
            }
        }
        return;
    }
    subdivide(node, positions, depth, true);
}

fn subtree_len(node: &OctreeNode) -> usize {
    match node.children.as_ref() {
        Some(children) => children.iter().map(subtree_len).sum(),
        None => node.indices.len(),
    }
}

fn take_uniform_sample(
    node: &mut OctreeNode,
    total: usize,
    quota: usize,
    leaf_start: &mut usize,
    owned: &mut Vec<u32>,
) {
    if let Some(children) = node.children.as_mut() {
        for child in children.iter_mut() {
            take_uniform_sample(child, total, quota, leaf_start, owned);
        }
        return;
    }

    let len = node.indices.len();
    let mut write_index = 0usize;
    // selected — глобальный ранг выборки по всем ранее обработанным листьям,
    // а не локальный счётчик текущего листа: иначе квота недобирается.
    let mut selected = owned.len();
    for read_index in 0..len {
        let global_rank = *leaf_start + read_index;
        let target_rank = if selected < quota {
            (selected as u64 * total as u64 / quota as u64) as usize
        } else {
            usize::MAX
        };
        let point_index = node.indices[read_index];
        if global_rank == target_rank {
            owned.push(point_index);
            selected += 1;
        } else {
            node.indices[write_index] = point_index;
            write_index += 1;
        }
    }
    node.indices.truncate(write_index);
    *leaf_start += len;
}

fn prepare_render_prefix(indices: Vec<u32>, render_budget: usize) -> (Vec<u32>, usize) {
    let len = indices.len();
    if len <= render_budget {
        return (indices, len);
    }
    if render_budget == 0 {
        return (indices, 0);
    }

    let mut reordered = Vec::with_capacity(len);
    let mut remaining = Vec::with_capacity(len - render_budget);
    let mut selected = 0usize;
    for (rank, point_index) in indices.into_iter().enumerate() {
        let target_rank = if selected < render_budget {
            (selected as u64 * len as u64 / render_budget as u64) as usize
        } else {
            usize::MAX
        };
        if rank == target_rank {
            reordered.push(point_index);
            selected += 1;
        } else {
            remaining.push(point_index);
        }
    }
    reordered.extend(remaining);
    (reordered, render_budget)
}

fn convert_node(node: &mut OctreeNode, render_budget: usize) -> ConvertedNode {
    let remaining = subtree_len(node);
    let mut owned_indices = Vec::new();
    if node.children.is_some() {
        let quota = remaining.min(LOD_NODE_SAMPLE_CAP);
        owned_indices.reserve(quota);
        take_uniform_sample(node, remaining, quota, &mut 0usize, &mut owned_indices);
    } else {
        owned_indices = std::mem::take(&mut node.indices);
    }

    let mut children = Vec::new();
    if let Some(octants) = node.children.as_mut() {
        for child in octants.iter_mut() {
            if subtree_len(child) > 0 {
                children.push(convert_node(child, render_budget));
            }
        }
    }

    let subtree_point_count = owned_indices.len()
        + children
            .iter()
            .map(|child| child.subtree_point_count)
            .sum::<usize>();
    let (owned_indices, render_point_count) = if children.is_empty() {
        prepare_render_prefix(owned_indices, render_budget)
    } else {
        let render_point_count = owned_indices.len();
        (owned_indices, render_point_count)
    };

    ConvertedNode {
        center: node.center,
        half_size: node.half_size,
        owned_indices,
        render_point_count,
        subtree_point_count,
        children,
    }
}

fn flatten_node(
    node: &mut ConvertedNode,
    source: &[f32],
    reordered: &mut Vec<f32>,
    nodes: &mut Vec<LodNode>,
) -> usize {
    let node_index = nodes.len();
    let offset = reordered.len() / 3;
    nodes.push(LodNode {
        center: node.center,
        half_size: node.half_size,
        offset,
        point_count: node.owned_indices.len(),
        render_point_count: node.render_point_count,
        subtree_point_count: node.subtree_point_count,
        children: Vec::new(),
    });
    for point_index in node.owned_indices.drain(..) {
        let base = point_index as usize * 3;
        if let Some(point) = source.get(base..base + 3) {
            reordered.extend_from_slice(point);
        }
    }
    let mut child_indices = Vec::with_capacity(node.children.len());
    for child in &mut node.children {
        child_indices.push(flatten_node(child, source, reordered, nodes));
    }
    if let Some(flat) = nodes.get_mut(node_index) {
        flat.children = child_indices;
    }
    node_index
}

fn build_lod_inner(positions: Vec<f32>, mut root: OctreeNode, render_budget: usize) -> LodBuild {
    refine_early_terminals(&mut root, &positions, 0);
    let mut converted = convert_node(&mut root, render_budget);
    drop(root);

    let mut reordered = Vec::with_capacity(positions.len());
    let mut nodes = Vec::new();
    flatten_node(&mut converted, &positions, &mut reordered, &mut nodes);
    drop(converted);

    LodBuild {
        positions: reordered,
        nodes,
    }
}

#[cfg(test)]
fn build_lod_with_budget(positions: Vec<f32>, root: OctreeNode, render_budget: usize) -> LodBuild {
    build_lod_inner(positions, root, render_budget)
}

pub(crate) fn build_lod(positions: Vec<f32>, root: OctreeNode) -> LodBuild {
    build_lod_inner(positions, root, POINT_CLOUD_OVERVIEW_POINT_BUDGET)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::{
        LOD_NODE_SAMPLE_CAP, LodBuild, build_lod_with_budget, prepare_render_prefix,
        refine_early_terminals,
    };
    use crate::overview::{OctreeNode, build_overview_with_budget};

    fn lcg_scene(point_count: usize) -> Vec<f32> {
        let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
        let mut next = move || {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            ((state >> 33) as f32) / (u32::MAX as f32) * 1000.0
        };
        let mut positions = Vec::with_capacity(point_count * 3);
        for _ in 0..point_count {
            positions.push(next());
            positions.push(next());
            positions.push(next());
        }
        positions
    }

    fn coordinate_multiset(positions: &[f32]) -> Vec<[u32; 3]> {
        let mut points: Vec<[u32; 3]> = positions
            .as_chunks::<3>()
            .0
            .iter()
            .map(|point| [point[0].to_bits(), point[1].to_bits(), point[2].to_bits()])
            .collect();
        points.sort_unstable();
        points
    }

    fn build_from_overview(positions: &[f32], render_budget: usize) -> LodBuild {
        let overview = build_overview_with_budget(positions, 1);
        let root = overview.root.expect("large scene must have an octree");
        build_lod_with_budget(positions.to_vec(), root, render_budget)
    }

    fn assert_hierarchy_invariants(source: &[f32], built: &LodBuild) {
        assert_eq!(
            coordinate_multiset(source),
            coordinate_multiset(&built.positions)
        );
        assert!(!built.nodes.is_empty());

        let point_count = built.positions.len() / 3;
        let mut by_offset: Vec<(usize, usize)> = built
            .nodes
            .iter()
            .map(|node| (node.offset, node.point_count))
            .collect();
        by_offset.sort_unstable();
        let mut expected_offset = 0usize;
        for (offset, count) in by_offset {
            assert_eq!(offset, expected_offset);
            assert!(count > 0);
            expected_offset += count;
        }
        assert_eq!(expected_offset, point_count);

        for (node_index, node) in built.nodes.iter().enumerate() {
            assert!(node.offset + node.point_count <= point_count);
            assert!(node.render_point_count > 0);
            assert!(node.render_point_count <= node.point_count);
            assert!(node.offset + node.subtree_point_count <= point_count);

            let mut subtree_count = node.point_count;
            let mut previous_child = None;
            for &child_index in &node.children {
                let child = built.nodes.get(child_index).expect("valid child index");
                assert!(child_index > node_index);
                if let Some(previous) = previous_child {
                    assert!(child_index > previous);
                }
                previous_child = Some(child_index);
                subtree_count += child.subtree_point_count;
            }
            assert_eq!(subtree_count, node.subtree_point_count);
            if !node.children.is_empty() {
                assert!(node.point_count <= LOD_NODE_SAMPLE_CAP);
            }

            let subtree_end = (node.offset + node.subtree_point_count) * 3;
            for point in built.positions[node.offset * 3..subtree_end]
                .as_chunks::<3>()
                .0
            {
                for (axis, value) in point.iter().enumerate() {
                    let center = f64::from(node.center[axis]);
                    let half_size = f64::from(node.half_size);
                    assert!(f64::from(*value) >= center - half_size);
                    assert!(f64::from(*value) <= center + half_size);
                }
            }
        }
    }

    fn terminal_root(point_count: usize, center: [f32; 3], half_size: f32) -> OctreeNode {
        OctreeNode {
            center,
            half_size,
            indices: (0..point_count as u32).collect(),
            children: None,
        }
    }

    #[test]
    fn hierarchy_is_lossless_consistent_and_deterministic() {
        let positions = lcg_scene(12_000);
        let first = build_from_overview(&positions, 64);
        let second = build_from_overview(&positions, 64);

        assert_hierarchy_invariants(&positions, &first);
        assert_eq!(first.nodes[0].point_count, LOD_NODE_SAMPLE_CAP);
        assert_eq!(first.positions, second.positions);
        assert_eq!(first.nodes.len(), second.nodes.len());
        for (left, right) in first.nodes.iter().zip(second.nodes.iter()) {
            assert_eq!(left.center, right.center);
            assert_eq!(left.half_size, right.half_size);
            assert_eq!(left.offset, right.offset);
            assert_eq!(left.point_count, right.point_count);
            assert_eq!(left.render_point_count, right.render_point_count);
            assert_eq!(left.subtree_point_count, right.subtree_point_count);
            assert_eq!(left.children, right.children);
        }
    }

    #[test]
    fn nondegenerate_single_octant_chain_is_refined() {
        let mut positions = Vec::new();
        for index in 0..6_000u32 {
            let coordinate = if index < 3_000 { 1.0 } else { 5.0 };
            let delta = (index % 100) as f32 * 0.001;
            positions.extend_from_slice(&[coordinate + delta, coordinate, coordinate]);
        }
        let root = terminal_root(6_000, [0.0, 0.0, 0.0], 8.0);

        let built = build_lod_with_budget(positions.clone(), root, 64);

        assert!(!built.nodes[0].children.is_empty());
        assert!(built.nodes.len() > 1);
        assert_hierarchy_invariants(&positions, &built);
    }

    #[test]
    fn geometric_stop_conditions_preserve_all_points() {
        let identical = vec![7.0; 6_000 * 3];
        let identical_build = build_lod_with_budget(
            identical.clone(),
            terminal_root(6_000, [7.0, 7.0, 7.0], 1.0),
            64,
        );
        assert!(identical_build.nodes[0].children.is_empty());
        assert_hierarchy_invariants(&identical, &identical_build);

        let mut min_size_positions = Vec::with_capacity(6_000 * 3);
        for index in 0..6_000 {
            let coordinate = if index % 2 == 0 { -1e-7 } else { 1e-7 };
            min_size_positions.extend_from_slice(&[coordinate, 0.0, coordinate]);
        }
        let min_size_build = build_lod_with_budget(
            min_size_positions.clone(),
            terminal_root(6_000, [0.0, 0.0, 0.0], 1e-6),
            64,
        );
        assert!(min_size_build.nodes[0].children.is_empty());
        assert_hierarchy_invariants(&min_size_positions, &min_size_build);

        let positions = lcg_scene(6_000);
        let mut max_depth_root = terminal_root(6_000, [500.0, 500.0, 500.0], 500.0);
        refine_early_terminals(&mut max_depth_root, &positions, 10);
        assert!(max_depth_root.children.is_none());
        assert_eq!(max_depth_root.indices.len(), 6_000);
    }

    #[test]
    fn large_offset_bounds_contain_extreme_points() {
        let positions = vec![100_000_000.0, 0.0, 0.0, 100_000_008.0, 0.0, 0.0];

        let built = build_from_overview(&positions, 64);
        let root = &built.nodes[0];
        let center = f64::from(root.center[0]);
        let half_size = f64::from(root.half_size);

        assert!(center - half_size <= f64::from(positions[0]));
        assert!(center + half_size >= f64::from(positions[3]));
        assert_hierarchy_invariants(&positions, &built);
    }

    #[test]
    fn oversized_terminal_uses_deterministic_uniform_prefix() {
        let indices: Vec<u32> = (0..20).collect();
        let (first, first_count) = prepare_render_prefix(indices.clone(), 8);
        let (second, second_count) = prepare_render_prefix(indices, 8);

        assert_eq!(first_count, 8);
        assert_eq!(second_count, 8);
        assert_eq!(first, second);
        assert_eq!(&first[..8], &[0, 2, 5, 7, 10, 12, 15, 17]);
        let mut sorted = first;
        sorted.sort_unstable();
        assert_eq!(sorted, (0..20).collect::<Vec<u32>>());
    }
}
