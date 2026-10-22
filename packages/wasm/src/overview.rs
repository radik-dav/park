//! Обзорный LOD (ADR-023, issue #111): октри поверх полных позиций и
//! стратифицированная выборка ≤ бюджета. Выборка — чистая функция входных
//! данных (без random), поэтому детерминирована.
//!
//! Бюджет параметризуется внутренней функцией ради быстрых unit-тестов;
//! публичная обёртка использует константу, зеркалящую TS-сторону.

/// Совпадает с `POINT_CLOUD_OVERVIEW_POINT_BUDGET` в
/// `packages/shared/src/constants.ts`. При изменении править обе стороны и
/// пересобрать WASM: `corepack pnpm -F wasm build`.
pub const POINT_CLOUD_OVERVIEW_POINT_BUDGET: usize = 2_000_000;

/// Максимальная глубина октри (спека: делим, пока листья не ≤ K или глубина 10).
const MAX_DEPTH: u32 = 10;

/// Узел больше не делится, когда точек в нём не больше K.
const LEAF_POINT_THRESHOLD: usize = 512;

/// Нижняя граница полуразмера узла: защита от деления на ноль и бесконечной
/// рекурсии на вырожденных сценах (все точки совпадают / плоскость).
const MIN_HALF_SIZE: f32 = 1e-6;

/// Столько мест в бюджете резервируем под точки-экстремумы (min/max по осям),
/// чтобы bounding box обзора совпадал с полным.
const RESERVED_EXTREME_POINTS: usize = 6;

struct OctreeNode {
    center: [f32; 3],
    half_size: f32,
    indices: Vec<u32>,
    children: Option<Box<[OctreeNode; 8]>>,
}

impl OctreeNode {
    fn volume(&self) -> f64 {
        let side = f64::from(self.half_size) * 2.0;
        side * side * side
    }
}

/// Октант точки относительно центра узла: бит 0 — x, бит 1 — y, бит 2 — z.
fn octant_of(center: [f32; 3], x: f32, y: f32, z: f32) -> usize {
    usize::from(x >= center[0])
        | (usize::from(y >= center[1]) << 1)
        | (usize::from(z >= center[2]) << 2)
}

fn child_bounds(center: [f32; 3], half_size: f32, octant: usize) -> ([f32; 3], f32) {
    let child_half = (half_size / 2.0).max(MIN_HALF_SIZE);
    let child_center = [
        if octant & 1 == 1 {
            center[0] + child_half
        } else {
            center[0] - child_half
        },
        if octant & 2 == 2 {
            center[1] + child_half
        } else {
            center[1] - child_half
        },
        if octant & 4 == 4 {
            center[2] + child_half
        } else {
            center[2] - child_half
        },
    ];
    (child_center, child_half)
}

fn subdivide(node: &mut OctreeNode, positions: &[f32], depth: u32) {
    if node.indices.len() <= LEAF_POINT_THRESHOLD || depth >= MAX_DEPTH {
        return;
    }

    // Забираем индексы узла сразу: внутренним узлам они не нужны (выборка
    // идёт по листьям), а удержание их во всех узлах дерева давало бы
    // O(n·глубина) живой памяти на время построения.
    let node_indices = std::mem::take(&mut node.indices);

    let mut buckets: [Vec<u32>; 8] = Default::default();
    for &index in &node_indices {
        let base = index as usize * 3;
        let (Some(&x), Some(&y), Some(&z)) = (
            positions.get(base),
            positions.get(base + 1),
            positions.get(base + 2),
        ) else {
            continue;
        };
        buckets[octant_of(node.center, x, y, z)].push(index);
    }

    // Вырожденный случай: все точки упали в один октант (совпадающие
    // координаты) — дальнейшее деление ничего не даст; возвращаем индексы
    // обратно в узел, иначе точки потеряются.
    let non_empty = buckets.iter().filter(|bucket| !bucket.is_empty()).count();
    if non_empty <= 1 {
        node.indices = node_indices;
        return;
    }
    drop(node_indices);

    let mut children: Vec<OctreeNode> = Vec::with_capacity(8);
    for (octant, bucket) in buckets.into_iter().enumerate() {
        let (child_center, child_half) = child_bounds(node.center, node.half_size, octant);
        children.push(OctreeNode {
            center: child_center,
            half_size: child_half,
            indices: bucket,
            children: None,
        });
    }
    let children_array: [OctreeNode; 8] = match children.try_into() {
        Ok(array) => array,
        // unreachable: children всегда ровно 8; без unwrap по workspace-lints.
        Err(_) => return,
    };
    node.children = Some(Box::new(children_array));

    if let Some(children) = node.children.as_mut() {
        for child in children.iter_mut() {
            subdivide(child, positions, depth + 1);
        }
    }
}

fn collect_leaves<'a>(node: &'a OctreeNode, leaves: &mut Vec<&'a OctreeNode>) {
    match node.children.as_ref() {
        Some(children) => {
            for child in children.iter() {
                collect_leaves(child, leaves);
            }
        }
        None => leaves.push(node),
    }
}

/// Индексы точек-экстремумов: min и max по каждой оси (первое вхождение при
/// равенстве — детерминизм). Нужны, чтобы bbox обзора совпадал с полным.
fn extreme_point_indices(positions: &[f32]) -> Vec<u32> {
    let point_count = positions.len() / 3;
    let mut extremes: Vec<u32> = Vec::with_capacity(RESERVED_EXTREME_POINTS);
    if point_count == 0 {
        return extremes;
    }

    let mut min_idx = [0usize; 3];
    let mut max_idx = [0usize; 3];
    for i in 1..point_count {
        for axis in 0..3 {
            let value = positions[i * 3 + axis];
            let current_min = positions[min_idx[axis] * 3 + axis];
            let current_max = positions[max_idx[axis] * 3 + axis];
            if value < current_min {
                min_idx[axis] = i;
            }
            if value > current_max {
                max_idx[axis] = i;
            }
        }
    }

    for axis in 0..3 {
        for index in [min_idx[axis], max_idx[axis]] {
            let index_u32 = index as u32;
            if !extremes.contains(&index_u32) {
                extremes.push(index_u32);
            }
        }
    }
    extremes
}

/// Стратифицированная выборка ≤ `budget` точек; пустой вектор, если сцена
/// уже помещается в бюджет (обзорная копия не нужна).
fn build_overview_positions_with_budget(positions: &[f32], budget: usize) -> Vec<f32> {
    let point_count = positions.len() / 3;
    if point_count <= budget || budget == 0 {
        return Vec::new();
    }

    let mut min = [f32::INFINITY; 3];
    let mut max = [f32::NEG_INFINITY; 3];
    for i in 0..point_count {
        for axis in 0..3 {
            let value = positions[i * 3 + axis];
            if value < min[axis] {
                min[axis] = value;
            }
            if value > max[axis] {
                max[axis] = value;
            }
        }
    }

    let center = [
        f32::midpoint(min[0], max[0]),
        f32::midpoint(min[1], max[1]),
        f32::midpoint(min[2], max[2]),
    ];
    let half_size = (max[0] - min[0])
        .max(max[1] - min[1])
        .max(max[2] - min[2])
        .max(MIN_HALF_SIZE)
        / 2.0;

    let mut root = OctreeNode {
        center,
        half_size,
        indices: (0..point_count as u32).collect(),
        children: None,
    };
    subdivide(&mut root, positions, 0);

    let mut leaves: Vec<&OctreeNode> = Vec::new();
    collect_leaves(&root, &mut leaves);
    // Пустые листья в выборке не участвуют.
    leaves.retain(|leaf| !leaf.indices.is_empty());

    // Места под экстремумы резервируем заранее, чтобы суммарно не выйти
    // за бюджет.
    let sampling_budget = budget.saturating_sub(RESERVED_EXTREME_POINTS);

    // Квота листа пропорциональна его объёму: обзор покрывает пространство
    // равномерно, независимо от локальной плотности исходного облака.
    let total_volume: f64 = leaves.iter().map(|leaf| leaf.volume()).sum();
    let mut quotas: Vec<usize> = if total_volume > 0.0 {
        leaves
            .iter()
            .map(|leaf| {
                let share = (sampling_budget as f64) * leaf.volume() / total_volume;
                (share.floor() as usize).min(leaf.indices.len())
            })
            .collect()
    } else {
        vec![0; leaves.len()]
    };

    // Остаток от округления раздаём листьям с наибольшим объёмом (при
    // равенстве — в порядке обхода дерева), пока есть ёмкость. Проходы по
    // отсортированному списку: каждый проход добавляет ≤ 1 точку на лист;
    // проход без единого добавления означает, что ёмкость исчерпана.
    // (Ранее был зацикленный обход с проверкой «все листья полны» O(L) на
    // каждый полный лист — на кластерных сценах это давало квадратичный
    // прогрев: десятки тысяч спарс-листьев × десятки проходов.)
    let mut allocated: usize = quotas.iter().sum();
    let mut by_volume: Vec<usize> = (0..leaves.len()).collect();
    by_volume.sort_by(|&a, &b| {
        leaves[b]
            .volume()
            .total_cmp(&leaves[a].volume())
            .then(a.cmp(&b))
    });
    while allocated < sampling_budget {
        let mut added_in_pass = false;
        for &leaf_pos in &by_volume {
            if allocated >= sampling_budget {
                break;
            }
            let quota = quotas[leaf_pos];
            if quota < leaves[leaf_pos].indices.len() {
                quotas[leaf_pos] = quota + 1;
                allocated += 1;
                added_in_pass = true;
            }
        }
        if !added_in_pass {
            break;
        }
    }

    let mut sampled: Vec<u32> = Vec::with_capacity(allocated + RESERVED_EXTREME_POINTS);
    for (leaf_pos, leaf) in leaves.iter().enumerate() {
        let quota = quotas[leaf_pos];
        if quota == 0 {
            continue;
        }
        // Равномерный шаг по индексам листа.
        let len = leaf.indices.len();
        for k in 0..quota {
            let pick = k * len / quota;
            if let Some(&index) = leaf.indices.get(pick) {
                sampled.push(index);
            }
        }
    }

    // Экстремумы добавляем в конец, пропуская уже отобранные.
    for extreme in extreme_point_indices(positions) {
        if !sampled.contains(&extreme) {
            sampled.push(extreme);
        }
    }

    let mut overview = Vec::with_capacity(sampled.len() * 3);
    for index in sampled {
        let base = index as usize * 3;
        if let Some(slice) = positions.get(base..base + 3) {
            overview.extend_from_slice(slice);
        }
    }
    overview
}

/// Обзорный LOD с прод-бюджетом (`POINT_CLOUD_OVERVIEW_POINT_BUDGET`).
pub fn build_overview_positions(positions: &[f32]) -> Vec<f32> {
    build_overview_positions_with_budget(positions, POINT_CLOUD_OVERVIEW_POINT_BUDGET)
}

#[cfg(test)]
mod tests {
    // В тестах unwrap/expect допустимы: workspace-lints запрещают их только в прод-коде.
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    /// Детерминированный LCG (тот же приём, что в генераторе perf-сцен):
    /// «случайные» координаты без внешних зависимостей.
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

    fn bbox(positions: &[f32]) -> ([f32; 3], [f32; 3]) {
        let mut min = [f32::INFINITY; 3];
        let mut max = [f32::NEG_INFINITY; 3];
        for i in 0..positions.len() / 3 {
            for axis in 0..3 {
                let value = positions[i * 3 + axis];
                if value < min[axis] {
                    min[axis] = value;
                }
                if value > max[axis] {
                    max[axis] = value;
                }
            }
        }
        (min, max)
    }

    #[test]
    fn scene_within_budget_yields_empty_overview() {
        let positions = lcg_scene(100);
        assert!(build_overview_positions_with_budget(&positions, 100).is_empty());
        assert!(build_overview_positions_with_budget(&positions, 10_000).is_empty());
    }

    #[test]
    fn sample_count_stays_within_budget() {
        let budget = 1_000;
        let positions = lcg_scene(50_000);
        let overview = build_overview_positions_with_budget(&positions, budget);
        assert_eq!(overview.len() % 3, 0);
        assert!(overview.len() / 3 <= budget);
        assert!(!overview.is_empty());
    }

    #[test]
    fn overview_bbox_matches_full_bbox() {
        let positions = lcg_scene(50_000);
        let overview = build_overview_positions_with_budget(&positions, 1_000);
        let (full_min, full_max) = bbox(&positions);
        let (over_min, over_max) = bbox(&overview);
        assert_eq!(over_min, full_min);
        assert_eq!(over_max, full_max);
    }

    #[test]
    fn sampling_is_deterministic() {
        let positions = lcg_scene(30_000);
        let first = build_overview_positions_with_budget(&positions, 800);
        let second = build_overview_positions_with_budget(&positions, 800);
        assert_eq!(first, second);
    }

    #[test]
    fn sampled_points_come_from_source_cloud() {
        let positions = lcg_scene(20_000);
        let overview = build_overview_positions_with_budget(&positions, 500);
        for i in 0..overview.len() / 3 {
            let point = &overview[i * 3..i * 3 + 3];
            let found = positions
                .chunks_exact(3)
                .any(|candidate| candidate == point);
            assert!(
                found,
                "точка обзора {point:?} отсутствует в исходном облаке"
            );
        }
    }

    #[test]
    fn clustered_scene_with_sparse_outliers_stays_within_budget() {
        // Регрессия на форму perf-сцен: плотный кластер (здания/ground) +
        // редкие выбросы далеко за его пределами. Спарс-листья огромного
        // объёма упираются квотой в свой размер — путь с отрезанными квотами
        // не должен ни зависать, ни выходить за бюджет.
        let mut positions: Vec<f32> = Vec::new();
        for i in 0..49_000u32 {
            let t = (i % 100) as f32;
            positions.extend_from_slice(&[t * 0.01, (i / 100 % 100) as f32 * 0.01, 0.0]);
        }
        for i in 0..1_000u32 {
            let t = i as f32;
            positions.extend_from_slice(&[t * 10.0 - 5_000.0, t * 7.0 - 3_500.0, t - 500.0]);
        }

        let budget = 1_000;
        let overview = build_overview_positions_with_budget(&positions, budget);
        assert_eq!(overview.len() % 3, 0);
        assert!(overview.len() / 3 <= budget);
        assert!(!overview.is_empty());

        let (full_min, full_max) = bbox(&positions);
        let (over_min, over_max) = bbox(&overview);
        assert_eq!(over_min, full_min);
        assert_eq!(over_max, full_max);
    }

    #[test]
    fn fully_degenerate_scene_keeps_points() {
        // Все точки совпадают: октри не делится (вырожденный октант), но
        // выборка обязана работать и точки не теряются.
        let mut positions: Vec<f32> = Vec::new();
        for _ in 0..5_000 {
            positions.extend_from_slice(&[7.0, 7.0, 7.0]);
        }
        let overview = build_overview_positions_with_budget(&positions, 100);
        assert_eq!(overview.len() % 3, 0);
        assert!(overview.len() / 3 <= 100);
        assert!(!overview.is_empty());
    }

    #[test]
    fn prod_budget_matches_shared_constant() {
        assert_eq!(POINT_CLOUD_OVERVIEW_POINT_BUDGET, 2_000_000);
    }
}
