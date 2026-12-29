# Test Checklist (Section 7)

Run locally against `http://localhost:3000` on 2026-12-29.

| Check | Result | Notes |
| --- | --- | --- |
| Phone-width view, all three styles switch | Verified markup/assets; **manual visual tap pending** | `room.html` has `viewport` meta, `height: 75vh` mobile rule, pinned `@google/model-viewer@4.4.0`, all three style chip hex sets (`Essential`, `Signature`, `Luxury`), zero prices, and `room.glb` serves `200 model/gltf-binary` (17.2 KB). Manual visual tap on phone/Safari still needed to confirm WebGL shading and touch orbit. |
| A lead submits and appears in the vendor inbox | **PASS** | `POST /api/leads` returned `201`, and `GET /api/vendor/leads` with valid PIN returned `200` containing the new lead (`id` matched, `boqNote` included). |
| A wrong PIN is blocked | **PASS** | `GET /api/vendor/leads` with `x-vendor-pin: 0000` returned `401`. |
| An invalid phone is rejected | **PASS** | `POST /api/leads` with `phone: "5123456789"` returned `400`. |
| A photo over 5 MB is rejected | **PASS** | Multipart `POST /api/leads` with a 6 MB JPEG returned `413` (`Photo must be 5 MB or smaller.`). Earlier 2 MB JPEG upload returned `201` and served `200 image/jpeg`. |
| BOQ for a `4 m × 5 m` room gives sensible numbers | **PASS** | Default `600 × 1200 mm`, `10%` wastage: area `20.00 m²` (approx.), `31 tiles` (approx.), skirting `17.10 m` (approx.). |
| JSON body limit (`100kb`) | **PASS** | `POST /api/leads` with a ~120 KB JSON body returned `413`. |
| Health check | **PASS** | `GET /api/health` returned `200 {"ok":true}`. |

## Manual checks to run after deploying to Render
1. Open `https://<your-app>.onrender.com/room.html` on your iPhone (on Jio mobile data — no Wi-Fi needed).
2. Confirm the 3D room loads and tapping **Essential**, **Signature**, and **Luxury** recolours floor, walls, sofa, and TV unit smoothly.
3. Submit a lead with your WhatsApp number, an optional photo, and a `4 m × 5 m` tile estimate.
4. Open `https://<your-app>.onrender.com/vendor.html`, unlock with your production `VENDOR_PIN`, verify the lead, photo link, and BOQ note show up, and change status to confirm persistence (remember: on Render Free Tier, data resets when the service spins down after 15 minutes idle or redeploys).
