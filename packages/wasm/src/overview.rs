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

pub(crate) struct OctreeNode {
    pub(crate) center: [f32; 3],
    pub(crate) half_size: f32,
    pub(crate) indices: Vec<u32>,
    pub(crate) children: Option<Box<[OctreeNode; 8]>>,
}

pub(crate) struct OverviewBuild {
    pub overview_positions: Vec<f32>,
    pub root: Option<OctreeNode>,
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

/// Возвращает f32 center/halfSize, чей математический bbox консервативно
/// содержит исходный f64-диапазон. Отдельно учитываем округление и центра, и
/// полуразмера: на large-offset сценах потеря нескольких f32 ULP в центре
/// иначе сдвигает границу внутрь и отсекает крайние точки от nearest-search.
fn conservative_bounds(min: [f64; 3], max: [f64; 3]) -> ([f32; 3], f32) {
    let mut center = [0.0; 3];
    let mut required_half_size = f64::from(MIN_HALF_SIZE);
    for axis in 0..3 {
        let exact_center = (min[axis] + max[axis]) / 2.0;
        // Расширенный child bbox может выйти за f32::MAX/MIN. Насыщение
        // сохраняет центр конечным, а required_half_size ниже покрывает весь
        // исходный f64-диапазон вместе с этой поправкой.
        center[axis] = exact_center.clamp(f64::from(f32::MIN), f64::from(f32::MAX)) as f32;
        let rounded_center = f64::from(center[axis]);
        required_half_size = required_half_size
            .max(rounded_center - min[axis])
            .max(max[axis] - rounded_center);
    }

    let mut half_size = required_half_size as f32;
    if f64::from(half_size) < required_half_size {
        // half_size конечен и положителен: следующий f32 по bits — next_up.
        half_size = f32::from_bits(half_size.to_bits() + 1);
    }
    (center, half_size)
}

fn child_bounds(center: [f32; 3], half_size: f32, octant: usize) -> ([f32; 3], f32) {
    let child_half = (f64::from(half_size) / 2.0).max(f64::from(MIN_HALF_SIZE));
    let mut min = [0.0; 3];
    let mut max = [0.0; 3];
    for axis in 0..3 {
        let direction = if octant & (1 << axis) == 0 { -1.0 } else { 1.0 };
        let child_center = f64::from(center[axis]) + direction * child_half;
        min[axis] = child_center - child_half;
        max[axis] = child_center + child_half;
    }
    conservative_bounds(min, max)
}

fn all_coordinates_equal(indices: &[u32], positions: &[f32]) -> bool {
    let Some(first) = indices.first().and_then(|index| {
        let base = *index as usize * 3;
        positions.get(base..base + 3)
    }) else {
        return true;
    };
    indices.iter().all(|index| {
        let base = *index as usize * 3;
        positions.get(base..base + 3).is_some_and(|point| {
            point
                .iter()
                .zip(first.iter())
                .all(|(a, b)| a.to_bits() == b.to_bits())
        })
    })
}

fn child_geometry_changes(node: &OctreeNode) -> bool {
    (0..8).any(|octant| {
        let (center, half_size) = child_bounds(node.center, node.half_size, octant);
        half_size.to_bits() != node.half_size.to_bits()
            || center
                .iter()
                .zip(node.center.iter())
                .any(|(a, b)| a.to_bits() != b.to_bits())
    })
}

pub(crate) fn subdivide(
    node: &mut OctreeNode,
    positions: &[f32],
    depth: u32,
    refine_single_octant: bool,
) {
    if node.indices.len() <= LEAF_POINT_THRESHOLD
        || depth >= MAX_DEPTH
        || (refine_single_octant && node.half_size <= MIN_HALF_SIZE)
    {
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

    // Overview сохраняет прежний ранний стоп. LOD доразделяет невырожденную
    // одиночную цепочку, но останавливается на совпадающих координатах и
    // геометрически вырожденных f32-узлах.
    let non_empty = buckets.iter().filter(|bucket| !bucket.is_empty()).count();
    if non_empty <= 1
        && (!refine_single_octant
            || all_coordinates_equal(&node_indices, positions)
            || node.half_size <= MIN_HALF_SIZE
            || !child_geometry_changes(node))
    {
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
            subdivide(child, positions, depth + 1, refine_single_octant);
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

/// Раздача остатка квот «водоналиванием»: пока остаток > 0 и есть
/// незаполненные листья, остаток распределяется пропорционально свободной
/// ёмкости (`len − quota`) среди незаполненных — итерация O(L), итераций на
/// практике 2–3. Копеечный остаток (все доли < 1) — largest-remainder по
/// одной точке. Возвращает число итераций — регрессионный тест #115
/// проверяет его вместо флаки-замера времени.
///
/// История: покруговая раздача по одной точке давала O(остаток × L) — на
/// профиле «гигантский кластер + миллион изолированных выбросов» это были
/// ~1M проходов по 4k листьям и +4.4 с к импорту.
fn distribute_remainder(lens: &[usize], quotas: &mut [usize], sampling_budget: usize) -> usize {
    let mut allocated: usize = quotas.iter().sum();
    let mut iterations = 0usize;

    while allocated < sampling_budget {
        iterations += 1;
        let remainder = sampling_budget - allocated;

        let total_capacity: usize = lens
            .iter()
            .enumerate()
            .map(|(pos, &len)| len.saturating_sub(quotas[pos]))
            .sum();
        if total_capacity == 0 {
            break;
        }

        let mut fractional: Vec<(usize, f64)> = Vec::new();
        let mut gave_any = false;
        for (pos, &len) in lens.iter().enumerate() {
            let capacity = len.saturating_sub(quotas[pos]);
            if capacity == 0 {
                continue;
            }
            let share = (remainder as f64) * (capacity as f64) / (total_capacity as f64);
            let give = (share.floor() as usize).min(capacity);
            fractional.push((pos, share - give as f64));
            if give > 0 {
                quotas[pos] += give;
                allocated += give;
                gave_any = true;
            }
        }

        if !gave_any {
            // Все доли < 1: largest-remainder — по одной точке листьям с
            // наибольшей дробной частью (при равенстве — в порядке обхода).
            fractional.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
            for (pos, _) in fractional {
                if allocated >= sampling_budget {
                    break;
                }
                quotas[pos] += 1;
                allocated += 1;
            }
        }
    }

    iterations
}

/// Стратифицированная выборка ≤ `budget` точек; пустой вектор, если сцена
/// уже помещается в бюджет (обзорная копия не нужна).
pub(crate) fn build_overview_with_budget(positions: &[f32], budget: usize) -> OverviewBuild {
    let point_count = positions.len() / 3;
    if point_count <= budget || budget == 0 {
        return OverviewBuild {
            overview_positions: Vec::new(),
            root: None,
        };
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

    let (center, half_size) = conservative_bounds(min.map(f64::from), max.map(f64::from));

    // При лимите файла 512 МБ число точек заведомо укладывается в u32 даже
    // для ASCII-форматов (~5 байт на точку → ≤ ~100M); try_from — защита
    // на случай будущего роста лимита.
    let point_count_u32 = u32::try_from(point_count).unwrap_or(u32::MAX);

    let mut root = OctreeNode {
        center,
        half_size,
        indices: (0..point_count_u32).collect(),
        children: None,
    };
    subdivide(&mut root, positions, 0, false);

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

    // Раздача остатка от округления — «водоналивание» (см. distribute_remainder).
    let lens: Vec<usize> = leaves.iter().map(|leaf| leaf.indices.len()).collect();
    distribute_remainder(&lens, &mut quotas, sampling_budget);
    let allocated: usize = quotas.iter().sum();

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

    // Экстремумы добавляем в конец, пропуская уже отобранные, но не выходя
    // за бюджет (актуально при budget < RESERVED_EXTREME_POINTS).
    for extreme in extreme_point_indices(positions) {
        if sampled.len() >= budget {
            break;
        }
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
    OverviewBuild {
        overview_positions: overview,
        root: Some(root),
    }
}

#[cfg(test)]
fn build_overview_positions_with_budget(positions: &[f32], budget: usize) -> Vec<f32> {
    build_overview_with_budget(positions, budget).overview_positions
}

/// Обзорный LOD с прод-бюджетом (`POINT_CLOUD_OVERVIEW_POINT_BUDGET`).
#[cfg(test)]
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
    fn conservative_bounds_near_f32_max_stay_finite() {
        let next_down = f32::from_bits(f32::MAX.to_bits() - 1);
        let ulp = f32::MAX - next_down;
        let min = f64::from(f32::MAX);
        let max = min + f64::from(ulp);

        let (center, half_size) = conservative_bounds([min; 3], [max; 3]);

        assert!(center.iter().all(|value| value.is_finite()));
        assert!(half_size.is_finite());
        for value in center {
            let lower = f64::from(value) - f64::from(half_size);
            let upper = f64::from(value) + f64::from(half_size);
            assert!(lower <= min);
            assert!(upper >= max);
        }
    }

    #[test]
    fn scene_within_budget_yields_empty_overview() {
        let positions = lcg_scene(100);
        assert!(build_overview_positions_with_budget(&positions, 100).is_empty());
        assert!(build_overview_positions_with_budget(&positions, 10_000).is_empty());
        assert!(build_overview_positions(&positions).is_empty());
    }

    #[test]
    fn overview_build_returns_tree_without_changing_positions() {
        let positions = lcg_scene(50_000);
        let built = build_overview_with_budget(&positions, 1_000);
        assert!(built.root.is_some());
        assert!(!built.overview_positions.is_empty());
        assert_eq!(
            built.overview_positions,
            build_overview_positions_with_budget(&positions, 1_000)
        );

        let small = lcg_scene(100);
        let small_build = build_overview_with_budget(&small, 100);
        assert!(small_build.root.is_none());
        assert!(small_build.overview_positions.is_empty());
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
                .as_chunks::<3>()
                .0
                .iter()
                .any(|candidate| candidate.as_slice() == point);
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
    fn micro_budget_caps_extreme_points() {
        // budget < RESERVED_EXTREME_POINTS: экстремумы не должны выйти за
        // бюджет (ревью #115).
        let positions = lcg_scene(100);
        let overview = build_overview_positions_with_budget(&positions, 3);
        assert_eq!(overview.len() % 3, 0);
        assert!(overview.len() / 3 <= 3);
        assert!(!overview.is_empty());

        let overview_one = build_overview_positions_with_budget(&positions, 1);
        assert_eq!(overview_one.len(), 3);
    }

    /// Профиль из ревью #115: 3M точек в кластере 1×1×1 + 1M изолированных
    /// выбросов (решётка 100³ с шагом, заведомо больше листа на глубине 10).
    fn reviewer_profile_scene() -> Vec<f32> {
        let mut positions: Vec<f32> = Vec::with_capacity((3_000_000 + 1_000_000) * 3);
        let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
        let mut next = move || {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            ((state >> 33) as f32) / (u32::MAX as f32)
        };
        for _ in 0..3_000_000 {
            positions.push(next());
            positions.push(next());
            positions.push(next());
        }
        for ix in 0..100 {
            for iy in 0..100 {
                for iz in 0..100 {
                    positions.extend_from_slice(&[
                        ix as f32 * 1000.0,
                        iy as f32 * 1000.0,
                        iz as f32 * 1000.0,
                    ]);
                }
            }
        }
        positions
    }

    #[test]
    fn reviewer_profile_end_to_end_within_prod_budget() {
        let positions = reviewer_profile_scene();
        let overview =
            build_overview_positions_with_budget(&positions, POINT_CLOUD_OVERVIEW_POINT_BUDGET);
        assert_eq!(overview.len() % 3, 0);
        assert!(overview.len() / 3 <= POINT_CLOUD_OVERVIEW_POINT_BUDGET);
        assert!(!overview.is_empty());

        let (full_min, full_max) = bbox(&positions);
        let (over_min, over_max) = bbox(&overview);
        assert_eq!(over_min, full_min);
        assert_eq!(over_max, full_max);
    }

    #[test]
    fn reviewer_profile_distribution_takes_few_iterations() {
        // Тот же профиль на уровне distribute_remainder: гигантский лист
        // кластера + миллион заполненных листьев-одиночек выбросов (в реальном
        // конвейере их объёмные квоты упираются в len = 1 — инициализируем так
        // же). Покруговая раздача делала бы ~1M проходов; «водоналивание»
        // обязано уложиться в несколько итераций O(L) — счётчик вместо
        // флаки-замера времени.
        let mut lens = vec![3_000_000usize];
        lens.extend(std::iter::repeat_n(1, 1_000_000));
        let mut quotas = vec![0usize; lens.len()];
        for (pos, &len) in lens.iter().enumerate() {
            if len == 1 {
                quotas[pos] = 1;
            }
        }

        let iterations =
            distribute_remainder(&lens, &mut quotas, POINT_CLOUD_OVERVIEW_POINT_BUDGET - 6);

        assert!(
            iterations <= 10,
            "раздача квот заняла {iterations} итераций — регрессия O(остаток × L)"
        );
        let total: usize = quotas.iter().sum();
        assert!(total <= POINT_CLOUD_OVERVIEW_POINT_BUDGET - 6);
        assert!(total > 0);
        for (pos, &quota) in quotas.iter().enumerate() {
            assert!(quota <= lens[pos]);
        }
    }

    #[test]
    fn waterfilling_distributes_by_free_capacity() {
        // Равномерные листья с нулевых квот: остаток делится поровну за
        // одну пропорциональную итерацию + largest-remainder на копейки.
        let lens = vec![1_000usize; 1_000];
        let mut quotas = vec![0usize; lens.len()];

        let iterations = distribute_remainder(&lens, &mut quotas, 500_000);

        assert!(iterations <= 10, "итераций: {iterations}");
        let total: usize = quotas.iter().sum();
        assert_eq!(total, 500_000);
        for (pos, &quota) in quotas.iter().enumerate() {
            assert!(quota <= lens[pos]);
            // Доли равны → квоты отличаются не больше чем на 1.
            assert!((499..=501).contains(&quota), "квота листа {pos}: {quota}");
        }
    }

    #[test]
    fn prod_budget_matches_shared_constant() {
        assert_eq!(POINT_CLOUD_OVERVIEW_POINT_BUDGET, 2_000_000);
    }
}
