use wasm_bindgen::prelude::*;

mod lod;
mod overview;

/// Совпадает с `MAX_POINT_CLOUD_FILE_SIZE_BYTES` в `packages/shared/src/constants.ts`.
const MAX_FILE_SIZE_BYTES: usize = 512 * 1024 * 1024;

fn file_too_large(len: usize) -> bool {
    len > MAX_FILE_SIZE_BYTES
}

/// Точка облака. Вне горячего пути парсинга: сцена передаётся плоским
/// `Vec<f32>` (интерлив x,y,z), а структура остаётся для построчного парсинга
/// ascii-вершин и тестов.
#[derive(Debug, Clone, PartialEq)]
pub struct PointCloudPoint {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

/// Бинарный контракт WASM↔JS (ADR-022): координаты — плоский интерлив
/// `x,y,z,x,y,z,…`; число точек = `positions.len() / 3`.
#[derive(Debug, Clone, PartialEq)]
pub struct PointCloudScene {
    pub format: String,
    pub positions: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ParseError {
    UnsupportedFormat,
    FileTooLarge,
    InvalidContent,
    UnsupportedPlyStorage,
    UnsupportedPlyVertexProps,
    UnsupportedPlyVertexListProps,
    MissingPlyXYZ,
    InvalidLas,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PlyStorageFormat {
    Ascii,
    BinaryLittleEndian,
    BinaryBigEndian,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PlyScalarKind {
    I8,
    U8,
    I16,
    U16,
    I32,
    U32,
    F32,
    F64,
}

impl PlyScalarKind {
    fn size(self) -> usize {
        match self {
            PlyScalarKind::I8 | PlyScalarKind::U8 => 1,
            PlyScalarKind::I16 | PlyScalarKind::U16 => 2,
            PlyScalarKind::I32 | PlyScalarKind::U32 | PlyScalarKind::F32 => 4,
            PlyScalarKind::F64 => 8,
        }
    }
}

#[derive(Debug, Clone)]
struct PlyVertexProp {
    name: String,
    kind: PlyScalarKind,
}

#[derive(Debug)]
struct PlyParsedHeader {
    storage: PlyStorageFormat,
    vertex_count: usize,
    vertex_props: Vec<PlyVertexProp>,
}

fn find_payload_start_after_end_header(bytes: &[u8]) -> Option<usize> {
    let needle = b"end_header";
    let mut offset = 0usize;
    while let Some(rel) = bytes[offset..]
        .windows(needle.len())
        .position(|w| w == needle)
    {
        let abs = offset + rel;
        let mut i = abs + needle.len();
        while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
            i += 1;
        }
        if bytes.get(i) == Some(&b'\r') {
            i += 1;
        }
        if bytes.get(i) == Some(&b'\n') {
            return Some(i + 1);
        }
        offset = abs + 1;
    }
    None
}

fn parse_ply_format_line(parts: &[&str]) -> Result<PlyStorageFormat, ParseError> {
    match parts.get(1).copied() {
        Some("ascii") => Ok(PlyStorageFormat::Ascii),
        Some("binary_little_endian") => Ok(PlyStorageFormat::BinaryLittleEndian),
        Some("binary_big_endian") => Ok(PlyStorageFormat::BinaryBigEndian),
        _ => Err(ParseError::UnsupportedPlyStorage),
    }
}

fn parse_ply_scalar_type(token: &str) -> Result<PlyScalarKind, ParseError> {
    match token {
        "char" | "int8" => Ok(PlyScalarKind::I8),
        "uchar" | "uint8" => Ok(PlyScalarKind::U8),
        "short" | "int16" => Ok(PlyScalarKind::I16),
        "ushort" | "uint16" => Ok(PlyScalarKind::U16),
        "int" | "int32" => Ok(PlyScalarKind::I32),
        "uint" | "uint32" => Ok(PlyScalarKind::U32),
        "float" | "float32" => Ok(PlyScalarKind::F32),
        "double" | "float64" => Ok(PlyScalarKind::F64),
        _ => Err(ParseError::UnsupportedPlyVertexProps),
    }
}

fn parse_ply_header(header_text: &str) -> Result<PlyParsedHeader, ParseError> {
    let mut lines = header_text.lines();

    let magic = lines
        .next()
        .map(str::trim)
        .ok_or(ParseError::InvalidContent)?;
    if !magic.eq_ignore_ascii_case("ply") {
        return Err(ParseError::InvalidContent);
    }

    let mut storage_format: Option<PlyStorageFormat> = None;
    let mut vertex_count: Option<usize> = None;
    let mut vertex_props: Vec<PlyVertexProp> = Vec::new();
    let mut in_vertex_element = false;

    for raw in lines {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with('#') || trimmed.to_lowercase().starts_with("comment ") {
            continue;
        }

        let lower = trimmed.to_lowercase();
        if lower.eq_ignore_ascii_case("end_header") {
            break;
        }

        let parts: Vec<&str> = lower.split_whitespace().collect();

        if lower.starts_with("format ") && parts.len() >= 2 {
            storage_format = Some(parse_ply_format_line(&parts)?);
            continue;
        }

        if lower.starts_with("element ") && parts.len() >= 3 {
            in_vertex_element = parts[1] == "vertex";
            if in_vertex_element {
                vertex_props.clear();
                vertex_count = Some(parts[2].parse().map_err(|_| ParseError::InvalidContent)?);
            }
            continue;
        }

        if lower.starts_with("property ") && in_vertex_element {
            if parts.get(1) == Some(&"list") {
                return Err(ParseError::UnsupportedPlyVertexListProps);
            }
            if parts.len() < 3 {
                return Err(ParseError::InvalidContent);
            }
            let scalar_token = parts[parts.len() - 2];
            let name = parts[parts.len() - 1].to_owned();
            vertex_props.push(PlyVertexProp {
                name,
                kind: parse_ply_scalar_type(scalar_token)?,
            });
        }
    }

    Ok(PlyParsedHeader {
        storage: storage_format.ok_or(ParseError::InvalidContent)?,
        vertex_count: vertex_count.ok_or(ParseError::InvalidContent)?,
        vertex_props,
    })
}

/// Смещения x/y/z в записи вершины, общий stride и типы полей координат.
type PlyVertexXyzLayout = (
    usize,
    usize,
    usize,
    usize,
    PlyScalarKind,
    PlyScalarKind,
    PlyScalarKind,
);

fn ply_vertex_xyz_layout(props: &[PlyVertexProp]) -> Result<PlyVertexXyzLayout, ParseError> {
    let mut stride = 0usize;
    let mut ox = None::<usize>;
    let mut oy = None::<usize>;
    let mut oz = None::<usize>;
    let mut xk = None::<PlyScalarKind>;
    let mut yk = None::<PlyScalarKind>;
    let mut zk = None::<PlyScalarKind>;

    for p in props {
        let nl = p.name.to_lowercase();
        match nl.as_str() {
            "x" => {
                ox = Some(stride);
                xk = Some(p.kind);
            }
            "y" => {
                oy = Some(stride);
                yk = Some(p.kind);
            }
            "z" => {
                oz = Some(stride);
                zk = Some(p.kind);
            }
            _ => {}
        }
        stride += p.kind.size();
    }

    Ok((
        ox.ok_or(ParseError::MissingPlyXYZ)?,
        oy.ok_or(ParseError::MissingPlyXYZ)?,
        oz.ok_or(ParseError::MissingPlyXYZ)?,
        stride,
        xk.ok_or(ParseError::MissingPlyXYZ)?,
        yk.ok_or(ParseError::MissingPlyXYZ)?,
        zk.ok_or(ParseError::MissingPlyXYZ)?,
    ))
}

fn read_ply_coord(
    blob: &[u8],
    base: usize,
    offset_within_vertex: usize,
    endian: PlyStorageFormat,
    kind: PlyScalarKind,
) -> Result<f32, ParseError> {
    let i = base + offset_within_vertex;
    let le = matches!(endian, PlyStorageFormat::BinaryLittleEndian);

    let read_u32 = || -> Result<u32, ParseError> {
        let s = blob.get(i..i + 4).ok_or(ParseError::InvalidContent)?;
        let b: [u8; 4] = s.try_into().map_err(|_| ParseError::InvalidContent)?;
        Ok(if le {
            u32::from_le_bytes(b)
        } else {
            u32::from_be_bytes(b)
        })
    };

    let read_u64 = || -> Result<u64, ParseError> {
        let s = blob.get(i..i + 8).ok_or(ParseError::InvalidContent)?;
        let b: [u8; 8] = s.try_into().map_err(|_| ParseError::InvalidContent)?;
        Ok(if le {
            u64::from_le_bytes(b)
        } else {
            u64::from_be_bytes(b)
        })
    };

    let v = match kind {
        PlyScalarKind::I8 => blob.get(i).copied().ok_or(ParseError::InvalidContent)? as i8 as f32,
        PlyScalarKind::U8 => blob.get(i).copied().ok_or(ParseError::InvalidContent)? as f32,
        PlyScalarKind::I16 => {
            let b = blob.get(i..i + 2).ok_or(ParseError::InvalidContent)?;
            let a: [u8; 2] = b.try_into().map_err(|_| ParseError::InvalidContent)?;
            (if le {
                i16::from_le_bytes(a)
            } else {
                i16::from_be_bytes(a)
            }) as f32
        }
        PlyScalarKind::U16 => {
            let b = blob.get(i..i + 2).ok_or(ParseError::InvalidContent)?;
            let a: [u8; 2] = b.try_into().map_err(|_| ParseError::InvalidContent)?;
            (if le {
                u16::from_le_bytes(a)
            } else {
                u16::from_be_bytes(a)
            }) as f32
        }
        PlyScalarKind::I32 => read_u32()? as i32 as f32,
        PlyScalarKind::U32 => read_u32()? as f32,
        PlyScalarKind::F32 => f32::from_bits(read_u32()?),
        PlyScalarKind::F64 => f64::from_bits(read_u64()?) as f32,
    };
    Ok(v)
}

fn parse_ply_vertices_binary(
    bytes: &[u8],
    payload_start: usize,
    header: &PlyParsedHeader,
) -> Result<PointCloudScene, ParseError> {
    let endian = header.storage;
    let (xo, yo, zo, stride, xk, yk, zk) = ply_vertex_xyz_layout(&header.vertex_props)?;

    let n = header.vertex_count;
    let body_len = stride.checked_mul(n).ok_or(ParseError::InvalidContent)?;
    let end = payload_start
        .checked_add(body_len)
        .ok_or(ParseError::InvalidContent)?;

    if bytes.len() < end {
        return Err(ParseError::InvalidContent);
    }

    let mut positions: Vec<f32> = Vec::new();
    positions
        .try_reserve_exact(n.checked_mul(3).ok_or(ParseError::InvalidContent)?)
        .map_err(|_| ParseError::InvalidContent)?;

    for v in 0..n {
        let base = payload_start + v * stride;
        positions.push(read_ply_coord(bytes, base, xo, endian, xk)?);
        positions.push(read_ply_coord(bytes, base, yo, endian, yk)?);
        positions.push(read_ply_coord(bytes, base, zo, endian, zk)?);
    }

    Ok(PointCloudScene {
        format: "ply".to_owned(),
        positions,
    })
}

fn parse_ply_ascii_vertices(
    body: &str,
    header: &PlyParsedHeader,
) -> Result<PointCloudScene, ParseError> {
    let vertex_count = header.vertex_count;
    let points = body
        .lines()
        .filter(|line| !line.trim().is_empty())
        .take(vertex_count)
        .map(parse_xyz_line)
        .collect::<Result<Vec<_>, _>>()?;

    if points.len() != vertex_count || points.is_empty() {
        return Err(ParseError::InvalidContent);
    }

    Ok(PointCloudScene {
        format: "ply".to_owned(),
        positions: points_to_positions(points),
    })
}

fn parse_ply(bytes: &[u8]) -> Result<PointCloudScene, ParseError> {
    let payload_start =
        find_payload_start_after_end_header(bytes).ok_or(ParseError::InvalidContent)?;

    let header_slice = bytes
        .get(..payload_start)
        .ok_or(ParseError::InvalidContent)?;
    let header_text = std::str::from_utf8(header_slice).map_err(|_| ParseError::InvalidContent)?;
    let header = parse_ply_header(header_text)?;

    match header.storage {
        PlyStorageFormat::Ascii => {
            let rest = bytes
                .get(payload_start..)
                .ok_or(ParseError::InvalidContent)?;
            let body = std::str::from_utf8(rest).map_err(|_| ParseError::InvalidContent)?;
            parse_ply_ascii_vertices(body, &header)
        }
        PlyStorageFormat::BinaryLittleEndian | PlyStorageFormat::BinaryBigEndian => {
            parse_ply_vertices_binary(bytes, payload_start, &header)
        }
    }
}

pub fn parse_point_cloud_content(
    file_name: &str,
    bytes: &[u8],
) -> Result<PointCloudScene, ParseError> {
    if file_too_large(bytes.len()) {
        return Err(ParseError::FileTooLarge);
    }

    let normalized_file_name = file_name.to_lowercase();

    if normalized_file_name.ends_with(".pcd") {
        return parse_ascii_pcd(bytes);
    }

    if normalized_file_name.ends_with(".ply") {
        return parse_ply(bytes);
    }

    if normalized_file_name.ends_with(".las") {
        return parse_las(bytes, "las");
    }

    if normalized_file_name.ends_with(".laz") {
        return parse_las(bytes, "laz");
    }

    Err(ParseError::UnsupportedFormat)
}

fn parse_las(bytes: &[u8], format: &str) -> Result<PointCloudScene, ParseError> {
    // Reader требует 'static источник, поэтому копируем буфер во владеющий Vec.
    let cursor = std::io::Cursor::new(bytes.to_vec());
    let mut reader = las::Reader::new(cursor).map_err(|_| ParseError::InvalidLas)?;

    // las 0.11: читаем все записи разом, координаты — колоночными аксессорами
    // (пропускают декодирование остальных полей записи).
    let data = reader.read_all().map_err(|_| ParseError::InvalidLas)?;
    let point_count = data.len();
    let mut positions: Vec<f32> = Vec::new();
    positions
        .try_reserve_exact(point_count.checked_mul(3).ok_or(ParseError::InvalidLas)?)
        .map_err(|_| ParseError::InvalidLas)?;

    for ((x, y), z) in data.x().zip(data.y()).zip(data.z()) {
        positions.push(x as f32);
        positions.push(y as f32);
        positions.push(z as f32);
    }

    if positions.is_empty() {
        return Err(ParseError::InvalidLas);
    }

    Ok(PointCloudScene {
        format: format.to_owned(),
        positions,
    })
}

fn set_object_property(
    object: &js_sys::Object,
    name: &str,
    value: &JsValue,
) -> Result<(), JsValue> {
    js_sys::Reflect::set(object, &JsValue::from_str(name), value)
        .map(|_| ())
        .map_err(|_| JsValue::from_str("Не удалось сформировать сцену"))
}

fn lod_node_to_js(node: &lod::LodNode) -> Result<js_sys::Object, JsValue> {
    let object = js_sys::Object::new();
    let center = js_sys::Array::new();
    for coordinate in node.center {
        center.push(&JsValue::from_f64(f64::from(coordinate)));
    }
    set_object_property(&object, "center", center.as_ref())?;
    set_object_property(
        &object,
        "halfSize",
        &JsValue::from_f64(f64::from(node.half_size)),
    )?;
    set_object_property(&object, "offset", &JsValue::from_f64(node.offset as f64))?;
    set_object_property(
        &object,
        "pointCount",
        &JsValue::from_f64(node.point_count as f64),
    )?;
    set_object_property(
        &object,
        "renderPointCount",
        &JsValue::from_f64(node.render_point_count as f64),
    )?;
    set_object_property(
        &object,
        "subtreePointCount",
        &JsValue::from_f64(node.subtree_point_count as f64),
    )?;
    let children = js_sys::Array::new();
    for child in &node.children {
        children.push(&JsValue::from_f64(*child as f64));
    }
    set_object_property(&object, "children", children.as_ref())?;
    Ok(object)
}

fn lod_nodes_to_js(nodes: &[lod::LodNode]) -> Result<js_sys::Array, JsValue> {
    let array = js_sys::Array::new();
    for node in nodes {
        array.push(lod_node_to_js(node)?.as_ref());
    }
    Ok(array)
}

/// Бинарный контракт WASM↔JS (ADR-022/024/029): возвращаем `{ format,
/// positions, overviewPositions, lodNodes }`. Оба буфера — `Float32Array` во
/// владении JS (по одному memcpy из wasm-памяти). Zero-copy view + mem::forget
/// не используем. `overviewPositions` и `lodNodes` пусты для малых сцен.
#[wasm_bindgen]
pub fn parse_point_cloud(file_name: &str, bytes: &[u8]) -> Result<JsValue, JsValue> {
    let parsed = parse_point_cloud_content(file_name, bytes).map_err(parse_error_to_js)?;
    let PointCloudScene {
        format,
        positions: parsed_positions,
    } = parsed;

    let overview::OverviewBuild {
        overview_positions: overview,
        root,
    } = overview::build_overview_with_budget(
        &parsed_positions,
        overview::POINT_CLOUD_OVERVIEW_POINT_BUDGET,
    );
    let (positions, nodes) = match root {
        Some(root) => {
            let lod::LodBuild { positions, nodes } = lod::build_lod(parsed_positions, root);
            (positions, nodes)
        }
        None => (parsed_positions, Vec::new()),
    };

    // До JS-границы исходный Vec, октри и index-векторы уже освобождены:
    // одновременно существуют не более двух полных копий positions.
    let js_positions = js_sys::Float32Array::new_with_length(positions.len() as u32);
    js_positions.copy_from(&positions);
    drop(positions);

    let overview_positions = js_sys::Float32Array::new_with_length(overview.len() as u32);
    overview_positions.copy_from(&overview);
    let lod_nodes = lod_nodes_to_js(&nodes)?;
    drop(nodes);

    let scene = js_sys::Object::new();
    set_object_property(&scene, "format", &JsValue::from_str(&format))?;
    set_object_property(&scene, "positions", js_positions.as_ref())?;
    set_object_property(&scene, "overviewPositions", overview_positions.as_ref())?;
    set_object_property(&scene, "lodNodes", lod_nodes.as_ref())?;

    Ok(scene.into())
}

fn parse_ascii_pcd(bytes: &[u8]) -> Result<PointCloudScene, ParseError> {
    let content = std::str::from_utf8(bytes).map_err(|_| ParseError::InvalidContent)?;
    let header_end_index = content
        .lines()
        .position(|line| line.trim().eq_ignore_ascii_case("data ascii"))
        .ok_or(ParseError::InvalidContent)?;

    let points = content
        .lines()
        .skip(header_end_index + 1)
        .filter(|line| !line.trim().is_empty())
        .map(parse_xyz_line)
        .collect::<Result<Vec<_>, _>>()?;

    if points.is_empty() {
        return Err(ParseError::InvalidContent);
    }

    Ok(PointCloudScene {
        format: "pcd".to_owned(),
        positions: points_to_positions(points),
    })
}

/// Раскладывает точки построчного ascii-парсинга в плоский интерлив x,y,z.
fn points_to_positions(points: Vec<PointCloudPoint>) -> Vec<f32> {
    let mut positions = Vec::with_capacity(points.len() * 3);
    for point in points {
        positions.push(point.x);
        positions.push(point.y);
        positions.push(point.z);
    }
    positions
}

fn parse_xyz_line(line: &str) -> Result<PointCloudPoint, ParseError> {
    let mut values = line.split_whitespace().take(3);
    let x = values
        .next()
        .ok_or(ParseError::InvalidContent)?
        .parse::<f32>()
        .map_err(|_| ParseError::InvalidContent)?;
    let y = values
        .next()
        .ok_or(ParseError::InvalidContent)?
        .parse::<f32>()
        .map_err(|_| ParseError::InvalidContent)?;
    let z = values
        .next()
        .ok_or(ParseError::InvalidContent)?
        .parse::<f32>()
        .map_err(|_| ParseError::InvalidContent)?;

    Ok(PointCloudPoint { x, y, z })
}

fn parse_error_to_js(error: ParseError) -> JsValue {
    let limit_mb = MAX_FILE_SIZE_BYTES / (1024 * 1024);
    let message = match error {
        ParseError::UnsupportedFormat => "Неподдерживаемый формат файла".to_owned(),
        ParseError::FileTooLarge => format!(
            "Файл превышает лимит ({limit_mb} МБ). После изменения лимита в коде выполните: corepack pnpm -F wasm build"
        ),
        ParseError::InvalidContent => "Не удалось распарсить файл. Для больших файлов поддерживаются ASCII и binary Little/Big-endian PLY с полями x, y, z у вершин.".to_owned(),
        ParseError::UnsupportedPlyStorage =>
            "Неподдерживаемый режим PLY (нужны ascii или binary_little_endian / binary_big_endian)".to_owned(),
        ParseError::UnsupportedPlyVertexProps => {
            "Неподдерживаемый тип поля вершины в PLY".to_owned()
        }
        ParseError::UnsupportedPlyVertexListProps => {
            "В этом PLY у вершин есть property list — такой файл пока не поддерживается".to_owned()
        }
        ParseError::MissingPlyXYZ =>
            "В заголовке PLY не найдены координаты вершин (нужны property с именами x, y и z).".to_owned(),
        ParseError::InvalidLas =>
            "Не удалось прочитать LAS/LAZ-файл. Проверьте, что файл не повреждён и использует поддерживаемую версию формата (LAS 1.0–1.4, laszip).".to_owned(),
    };
    JsValue::from_str(&message)
}

#[cfg(test)]
mod tests {
    // В тестах unwrap/expect допустимы: workspace-lints запрещают их только в прод-коде.
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn parses_ascii_pcd() {
        let pcd = b"# .PCD v0.7 - Point Cloud Data file format
VERSION 0.7
FIELDS x y z
SIZE 4 4 4
TYPE F F F
COUNT 1 1 1
WIDTH 2
HEIGHT 1
POINTS 2
DATA ascii
1.0 2.0 3.0
4.0 5.0 6.0";

        let parsed = parse_point_cloud_content("scene.pcd", pcd).expect("PCD should parse");

        assert_eq!(parsed.format, "pcd");
        assert_eq!(parsed.positions.len(), 6);
        assert_eq!(&parsed.positions[0..3], &[1.0, 2.0, 3.0]);
    }

    #[test]
    fn positions_length_is_multiple_of_three() {
        let pcd = b"DATA ascii
1.0 2.0 3.0
4.0 5.0 6.0
7.0 8.0 9.0";

        let parsed = parse_point_cloud_content("scene.pcd", pcd).expect("PCD should parse");
        assert_eq!(parsed.positions.len() % 3, 0);
        assert_eq!(parsed.positions.len() / 3, 3);
    }

    #[test]
    fn parses_ascii_ply() {
        let ply = b"ply
format ascii 1.0
element vertex 2
property float x
property float y
property float z
end_header
1.5 2.5 3.5
7.0 8.0 9.0";

        let parsed = parse_point_cloud_content("cloud.ply", ply).expect("PLY should parse");

        assert_eq!(parsed.format, "ply");
        assert_eq!(parsed.positions.len(), 6);
        assert_eq!(parsed.positions[5], 9.0);
    }

    #[test]
    fn parses_binary_little_endian_ply() {
        let header = "ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n";

        let mut ply = Vec::new();
        ply.extend_from_slice(header.as_bytes());
        ply.extend_from_slice(&1.5_f32.to_le_bytes());
        ply.extend_from_slice(&2.5_f32.to_le_bytes());
        ply.extend_from_slice(&3.5_f32.to_le_bytes());
        ply.extend_from_slice(&10.0_f32.to_le_bytes());
        ply.extend_from_slice(&11.0_f32.to_le_bytes());
        ply.extend_from_slice(&12.25_f32.to_le_bytes());

        let parsed = parse_point_cloud_content("b.ply", &ply).expect("binary LE PLY should parse");
        assert_eq!(parsed.positions.len(), 6);
        assert_eq!(parsed.positions[0], 1.5);
        assert!((parsed.positions[5] - 12.25).abs() < f32::EPSILON);
    }

    #[test]
    fn parses_binary_ply_vertex_with_extra_props() {
        let header = "ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty uchar red\nproperty float x\nproperty float y\nproperty float z\nend_header\n";

        let mut ply = Vec::new();
        ply.extend_from_slice(header.as_bytes());
        ply.push(200u8);
        ply.extend_from_slice(&(-1.0_f32).to_le_bytes());
        ply.extend_from_slice(&2.0_f32.to_le_bytes());
        ply.extend_from_slice(&3.0_f32.to_le_bytes());

        let parsed =
            parse_point_cloud_content("c.ply", &ply).expect("binary PLY with uchar before xyz");
        assert_eq!(parsed.positions.len(), 3);
        assert_eq!(parsed.positions[2], 3.0);
    }

    #[test]
    fn parses_ascii_ply_and_ignores_face_section() {
        let ply = b"ply
format ascii 1.0
element vertex 2
property float x
property float y
property float z
element face 1
property list uchar int vertex_indices
end_header
1.0 2.0 3.0
4.0 5.0 6.0
3 0 1 2";

        let parsed =
            parse_point_cloud_content("mesh.ply", ply).expect("PLY with face should parse");
        assert_eq!(parsed.positions.len(), 6);
        assert_eq!(parsed.positions[0], 1.0);
        assert_eq!(parsed.positions[3], 4.0);
    }

    #[test]
    fn parses_ascii_ply_with_extra_vertex_properties_and_blank_lines() {
        let ply = b"ply
format ascii 1.0
element vertex 2
property float x
property float y
property float z
property uchar red
property uchar green
property uchar blue
end_header

1.0 2.0 3.0 255 0 0

4.5 5.5 6.5 0 255 0
";

        let parsed =
            parse_point_cloud_content("colored.ply", ply).expect("PLY with colors should parse");
        assert_eq!(parsed.positions.len(), 6);
        assert_eq!(parsed.positions[2], 3.0);
        assert_eq!(parsed.positions[3], 4.5);
    }

    #[test]
    fn rejects_unsupported_extension() {
        let data = b"whatever";
        let parsed = parse_point_cloud_content("cloud.txt", data);
        assert_eq!(parsed, Err(ParseError::UnsupportedFormat));
    }

    #[test]
    fn rejects_too_large_file_by_length() {
        assert!(file_too_large(MAX_FILE_SIZE_BYTES + 1));
        assert!(!file_too_large(MAX_FILE_SIZE_BYTES));
    }

    #[test]
    fn rejects_malformed_content() {
        let malformed = b"DATA ascii
1.0 2.0";
        let parsed = parse_point_cloud_content("cloud.pcd", malformed);
        assert_eq!(parsed, Err(ParseError::InvalidContent));
    }

    fn write_las_bytes(compressed: bool) -> Vec<u8> {
        let mut builder = las::Builder::default();
        builder.point_format.is_compressed = compressed;
        builder.version = las::Version::new(1, 4);
        let header = builder.into_header().expect("header");

        let mut writer =
            las::Writer::new(std::io::Cursor::new(Vec::new()), header).expect("writer");
        for i in 0..3i64 {
            let point = las::Point {
                x: i as f64,
                y: (i * 10) as f64,
                z: (i * 100) as f64,
                ..Default::default()
            };
            writer.write_point(point).expect("write point");
        }
        writer.close().expect("close writer");
        writer.into_inner().expect("into inner").into_inner()
    }

    #[test]
    fn parses_las() {
        let bytes = write_las_bytes(false);
        let parsed = parse_point_cloud_content("cloud.las", &bytes).expect("LAS should parse");
        assert_eq!(parsed.format, "las");
        assert_eq!(parsed.positions.len(), 9);
        assert_eq!(parsed.positions[0], 0.0);
        assert_eq!(parsed.positions[4], 10.0);
        assert_eq!(parsed.positions[8], 200.0);
    }

    #[test]
    fn parses_laz() {
        let bytes = write_las_bytes(true);
        let parsed = parse_point_cloud_content("cloud.laz", &bytes).expect("LAZ should parse");
        assert_eq!(parsed.format, "laz");
        assert_eq!(parsed.positions.len(), 9);
        assert_eq!(parsed.positions[3], 1.0);
        assert_eq!(parsed.positions[7], 20.0);
    }

    #[test]
    fn rejects_malformed_las() {
        let parsed = parse_point_cloud_content("cloud.las", b"not a las file");
        assert_eq!(parsed, Err(ParseError::InvalidLas));
    }

    #[test]
    fn rejects_empty_las_points() {
        let mut builder = las::Builder::default();
        builder.version = las::Version::new(1, 4);
        let header = builder.into_header().expect("header");
        let mut writer =
            las::Writer::new(std::io::Cursor::new(Vec::new()), header).expect("writer");
        writer.close().expect("close writer");
        let bytes = writer.into_inner().expect("into inner").into_inner();

        let parsed = parse_point_cloud_content("cloud.las", &bytes);
        assert_eq!(parsed, Err(ParseError::InvalidLas));
    }
}
