# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/); versions
follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-15

### Added

- Cloudflare Workers + KV activation gate for fixed-link auto-delivery:
  buyers activate with a shared access code + their order number, each
  order binds to a limited number of devices (default 2).
- Paid content served only with a valid activation token; returning
  buyers on a bound device skip the form.
- Admin API: list activated orders, reset an order's devices, rotate
  the access code without redeploying (leak response).
- Activation rate limiting (30 attempts / IP / 10 min, best effort).
- Configurable `MAX_DEVICES` and `ORDER_PATTERN`.
- Bilingual README (English / 中文), build script, test suite with
  mock KV, GitHub Actions CI.
