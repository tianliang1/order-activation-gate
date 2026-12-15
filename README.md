# order-activation-gate

[![CI](https://github.com/tianliang1/order-activation-gate/actions/workflows/ci.yml/badge.svg)](https://github.com/tianliang1/order-activation-gate/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Sell a digital product on a marketplace whose auto-delivery only supports
**one fixed link + access code for every buyer** — no per-order license
keys. Buyers activate with the shared access code plus **their own order
number**; each order binds to a limited number of devices, and the paid
content is only served after activation.

Runs on **Cloudflare Workers + KV** (free tier is enough for most indie
sellers). Zero dependencies, ~200 lines.

**Live demo:** https://order-activation-gate-demo.sky-radar.workers.dev/
— access code `DEMO2026`, use any 12–32 character order number
(e.g. `2026121500012345`).

## The problem

Many marketplaces (Xiaohongshu shop, Xianyu, Taobao digital goods, …)
auto-deliver the exact same message to every buyer: a link and an
extraction/access code. There is no way to issue a unique key per order,
so a leaked link + code works for everyone, forever.

This gate adds the missing per-order check on your side:

1. Buyer orders → marketplace auto-sends your fixed link + access code.
2. Buyer opens the link, enters the access code **and their order number**.
3. The worker verifies the code, binds that order to the buyer's device
   (default: max 2 devices per order), and issues a token.
4. Paid content is served only with a valid token — it never ships in the
   public page source.
5. Returning buyers on a bound device skip the form automatically.

## Honest limitations

- **Order numbers cannot be verified against the marketplace.** There is
  no API for that. The gate checks the access code, the order-number
  format, and the device limit. If the link + code leak, someone can
  invent an order number and activate.
- Mitigations built in: per-order device limit, activation rate limiting,
  and **one-call access-code rotation** — rotate the code, update your
  auto-delivery message, and the leaked pair dies while already-activated
  buyers keep working. Compare the admin order count with your sales
  volume to spot leaks.
- This raises the cost of sharing from "forward one message" to "every
  freeloader needs a fresh fake order and burns a device slot". It is a
  practical deterrent for low-priced digital goods, not DRM.

## Quick start

```bash
git clone https://github.com/<you>/order-activation-gate.git
cd order-activation-gate

# 1. Put your product page at src/content.html
#    (any self-contained HTML; src/content.example.html shows the shape)

# 2. Create the KV namespace and copy the config
npx wrangler kv namespace create GATE_KV
cp wrangler.toml.example wrangler.toml   # paste the namespace id inside

# 3. Set secrets
npx wrangler secret put ACCESS_CODE      # the code buyers receive
npx wrangler secret put ADMIN_KEY        # long random string, keep private

# 4. Build + deploy
npm run deploy
```

Then set your marketplace auto-delivery message to the worker URL plus
the access code, e.g.:

```
Thanks for your order!
Open: https://order-activation-gate.<your-subdomain>.workers.dev/
Access code: DEMO2026
Enter the code and your order number to activate (up to 2 devices).
```

## Configuration

| Name | Required | Default | Meaning |
|---|---|---|---|
| `GATE_KV` | yes | — | KV namespace binding |
| `ACCESS_CODE` | yes | — | Shared code sent to every buyer |
| `ADMIN_KEY` | yes | — | Secret for `/api/admin/*` |
| `MAX_DEVICES` | no | `2` | Devices allowed per order |
| `ORDER_PATTERN` | no | `^[A-Z0-9]{12,32}$` | Regex for order numbers (after stripping spaces/hyphens, upper-cased) |

## API

| Endpoint | Auth | Description |
|---|---|---|
| `GET /` | — | Activation page |
| `POST /api/activate` | access code + order no. | Bind device, returns `{ token }` |
| `GET /api/content` | `x-token` header | Paid content page |
| `GET /api/admin/orders` | `x-admin-key` | List activated orders + device counts |
| `POST /api/admin/reset` | `x-admin-key` | Clear an order's devices/tokens (buyer switched phones) |
| `POST /api/admin/set-access-code` | `x-admin-key` | Rotate the access code (leak response) |

## Development

```bash
npm test        # node --test, mock KV, no Cloudflare account needed
npm run build   # embed gate/content HTML into dist/worker.js
```

## 中文说明

在小红书店铺、闲鱼等平台卖数字商品（测试、资料、工具页）时，自动发货
只能发**固定的链接 + 提取码**，做不到一单一码，链接泄露就等于免费。
本项目在你自己这边补上按订单校验：买家用提取码 + **自己的订单号**
激活，每个订单最多绑定 2 台设备（可改），付费内容激活后才由服务器
下发，不出现在公开页面源码里。跑在 Cloudflare Workers 免费版 + KV 上，
零依赖。

注意：后端**无法验证订单号在平台是否真实存在/已付款**（平台没有这个
接口），只能校验提取码、订单号格式和设备数。链接+提取码若泄露，编造
订单号也能激活——处置办法是用管理员接口一键更换提取码并同步自动发货
内容，已激活买家不受影响；平时拿后台激活订单数和销量对账即可发现泄露。

部署步骤见上方 Quick start；把你的产品页放为 `src/content.html`，
建 KV、设 `ACCESS_CODE`/`ADMIN_KEY` 两个密钥，`npm run deploy` 即可。

## Roadmap

- [ ] Node.js edition (self-host without Cloudflare)
- [ ] Admin web UI (orders, reset, rotate code without curl)
- [ ] Per-product access codes (sell several products from one worker)
- [ ] Activation analytics (daily activations, device-limit hits)

## License

MIT
