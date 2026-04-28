use serde::Serialize;
use wasm_bindgen::prelude::*;

const MAX_FILE_SIZE_BYTES: usize = 50 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PointCloudPoint {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PointCloudScene {
    pub format: String,
    pub points: Vec<PointCloudPoint>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ParseError {
    UnsupportedFormat,
    FileTooLarge,
    InvalidContent,
}

pub fn parse_point_cloud_content(file_name: &str, bytes: &[u8]) -> Result<PointCloudScene, ParseError> {
    if bytes.len() > MAX_FILE_SIZE_BYTES {
        return Err(ParseError::FileTooLarge);
    }

    let normalized_file_name = file_name.to_lowercase();

    if normalized_file_name.ends_with(".pcd") {
        return parse_ascii_pcd(bytes);
    }

    if normalized_file_name.ends_with(".ply") {
        return parse_ascii_ply(bytes);
    }

    Err(ParseError::UnsupportedFormat)
}

#[wasm_bindgen]
pub fn parse_point_cloud(file_name: &str, bytes: &[u8]) -> Result<JsValue, JsValue> {
    let parsed = parse_point_cloud_content(file_name, bytes).map_err(parse_error_to_js)?;
    serde_wasm_bindgen::to_value(&parsed).map_err(|_| JsValue::from_str("Не удалось сериализовать сцену"))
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
        points,
    })
}

fn parse_ascii_ply(bytes: &[u8]) -> Result<PointCloudScene, ParseError> {
    let content = std::str::from_utf8(bytes).map_err(|_| ParseError::InvalidContent)?;
    let lines = content.lines().collect::<Vec<_>>();
    let header_end_index = lines
        .iter()
        .position(|line| line.trim().eq_ignore_ascii_case("end_header"))
        .ok_or(ParseError::InvalidContent)?;

    let vertex_count = lines
        .iter()
        .take(header_end_index)
        .find_map(|line| parse_vertex_count(line.trim()))
        .ok_or(ParseError::InvalidContent)?;

    let points = lines
        .iter()
        .skip(header_end_index + 1)
        .filter(|line| !line.trim().is_empty())
        .take(vertex_count)
        .copied()
        .map(parse_xyz_line)
        .collect::<Result<Vec<_>, _>>()?;

    if points.len() != vertex_count || points.is_empty() {
        return Err(ParseError::InvalidContent);
    }

    Ok(PointCloudScene {
        format: "ply".to_owned(),
        points,
    })
}

fn parse_vertex_count(line: &str) -> Option<usize> {
    let mut parts = line.split_whitespace();
    let first = parts.next()?;
    let second = parts.next()?;
    let third = parts.next()?;

    if first != "element" || second != "vertex" {
        return None;
    }

    third.parse::<usize>().ok()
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
    let message = match error {
        ParseError::UnsupportedFormat => "Неподдерживаемый формат файла",
        ParseError::FileTooLarge => "Файл слишком большой",
        ParseError::InvalidContent => "Не удалось распарсить содержимое файла",
    };
    JsValue::from_str(message)
}

#[cfg(test)]
mod tests {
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
        assert_eq!(parsed.points.len(), 2);
        assert_eq!(
            parsed.points[0],
            PointCloudPoint {
                x: 1.0,
                y: 2.0,
                z: 3.0
            }
        );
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
        assert_eq!(parsed.points.len(), 2);
        assert_eq!(parsed.points[1].z, 9.0);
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

        let parsed = parse_point_cloud_content("mesh.ply", ply).expect("PLY with face should parse");
        assert_eq!(parsed.points.len(), 2);
        assert_eq!(parsed.points[0].x, 1.0);
        assert_eq!(parsed.points[1].x, 4.0);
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
        assert_eq!(parsed.points.len(), 2);
        assert_eq!(parsed.points[0].z, 3.0);
        assert_eq!(parsed.points[1].x, 4.5);
    }

    #[test]
    fn rejects_unsupported_extension() {
        let data = b"whatever";
        let parsed = parse_point_cloud_content("cloud.txt", data);
        assert_eq!(parsed, Err(ParseError::UnsupportedFormat));
    }

    #[test]
    fn rejects_too_large_file() {
        let huge = vec![b'a'; MAX_FILE_SIZE_BYTES + 1];
        let parsed = parse_point_cloud_content("cloud.pcd", &huge);
        assert_eq!(parsed, Err(ParseError::FileTooLarge));
    }

    #[test]
    fn rejects_malformed_content() {
        let malformed = b"DATA ascii
1.0 2.0";
        let parsed = parse_point_cloud_content("cloud.pcd", malformed);
        assert_eq!(parsed, Err(ParseError::InvalidContent));
    }
}
