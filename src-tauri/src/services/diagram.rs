//! Sơ đồ (US-52): file .svg do app vẽ, app khác xem như ảnh. Các khối và dây nối nằm trong thẻ `<metadata>` để sửa tiếp.
//! Rust chỉ nhận ra file như vậy và lấy chữ để tìm; vẽ và sửa là việc của `src/edit/diagram.ts`.

use serde::Deserialize;

const OPEN: &str = "<metadata id=\"bookstore-so-do\">";
const CLOSE: &str = "</metadata>";

#[derive(Deserialize)]
struct Diagram {
    nodes: Vec<Node>,
    edges: Vec<Edge>,
}

#[derive(Deserialize)]
struct Node {
    text: String,
    #[serde(default)]
    note: String,
}

#[derive(Deserialize)]
struct Edge {
    #[serde(default)]
    label: String,
}

/// Chữ trong Sơ đồ: tên và dòng phụ của từng khối, rồi nhãn của dây nối. `None` khi `svg` không phải Sơ đồ của app.
pub fn texts(svg: &str) -> Option<Vec<String>> {
    if !svg.trim_start_matches('\u{feff}').trim_start().starts_with("<svg") {
        return None;
    }
    let data = svg.split_once(OPEN)?.1.split_once(CLOSE)?.0;
    let data = data.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&amp;", "&");
    let d: Diagram = serde_json::from_str(&data).ok()?;
    let texts = d.nodes.into_iter().flat_map(|n| [n.text, n.note]).chain(d.edges.into_iter().map(|e| e.label));
    Some(texts.filter(|t| !t.trim().is_empty()).collect())
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// Sơ đồ có các khối tên `names`.
    pub fn svg(names: &[&str]) -> String {
        let nodes: Vec<_> = names.iter().enumerate().map(|(i, t)| serde_json::json!({"id": i, "kind": "server", "x": 0, "y": 0, "text": t})).collect();
        let data = serde_json::json!({"version": 1, "nodes": nodes, "edges": []}).to_string();
        let data = data.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
        format!("<svg xmlns=\"http://www.w3.org/2000/svg\">{OPEN}{data}{CLOSE}<text>x</text></svg>")
    }

    #[test]
    fn lay_chu_cua_khoi_va_day() {
        let s = format!(
            r#"<svg xmlns="x">{OPEN}{{"version":1,"nodes":[{{"id":1,"text":"R&amp;D &lt;1&gt;","note":"10.0.0.1"}},{{"id":2,"text":" "}}],"edges":[{{"from":1,"to":2,"label":"VLAN 10"}},{{"from":2,"to":1}}]}}{CLOSE}</svg>"#
        );
        assert_eq!(texts(&s).unwrap(), ["R&D <1>", "10.0.0.1", "VLAN 10"]);
        assert_eq!(texts(&svg(&[])).unwrap(), Vec::<String>::new());
    }

    #[test]
    fn anh_khac_hay_du_lieu_hong_thi_khong_phai_so_do() {
        for s in ["", "<svg></svg>", &format!("chữ {}", svg(&["a"])), &svg(&["a"]).replace("nodes", "x"), &svg(&["a"]).replace(CLOSE, "")] {
            assert_eq!(texts(s), None, "{s}");
        }
    }
}
