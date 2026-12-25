# 13. HTML an toàn, .zip có ảnh

Status: ready-for-agent
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-12, US-17, US-23

## Việc cần làm

ammonia bỏ script ở phía Rust, iframe sandbox, CSP. Nhận .zip có một .md hoặc .html kèm ảnh.

## Xong khi

- Test của US-17: script, onclick, `javascript:`, khung nhúng đều không chạy, không gọi được command.
- Mọi tiêu chí của US-12 có test.

## Comments
