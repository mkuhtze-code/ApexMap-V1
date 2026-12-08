# Gold-Standard Operations Dashboard Reference Specification (Archtech)

## 1. Preserved Gold-Standard Visual References
The 3 gold-standard reference designs attached by the user are permanently saved in this workspace at:
1. **Vision UI Luminous Glass Bento** — `/public/assets/aistudio/image_73718d73.png`
2. **Control AI Synaptic Node-Graph & Smoked-Glass Inspector** — `/public/assets/aistudio/image_552d2966.png`
3. **Quantum Control Precision Telemetry Console** — `/public/assets/aistudio/image_1528e28b.png`

---

## 2. Visual System & Component DNA (Zero Lists, Zero Equal Tabs)

### Surface & Atmospheric Lighting
- **Canvas Backdrop**: Deep sapphire-obsidian radial gradient (`#030714` base with `#0b2870` royal cobalt bloom top-left and `#053a54` deep teal-cyan ambient glow lower-right).
- **Glass Bento Surface**: `linear-gradient(127.09deg, rgba(6, 11, 40, 0.94) 19.41%, rgba(10, 14, 35, 0.56) 76.65%)`, `border-radius: 20px`, `1px solid rgba(255, 255, 255, 0.08)`, soft backdrop blur.
- **Recessed Chart Wells**: `#060B28` inner wells (`rounded-2xl`) giving visual depth beneath bright data curves, bars, and dot-matrix telemetry waves.
- **Icon Badges**: Vivid electric-blue (`#0075FF`) rounded-xl (`12px`) squares with crisp white vector icons and subtle sapphire glow.

### Deterministic Telemetry Layout (Fed Exclusively by `OperationPulse`, `JobSignal`, `LeadSignal`, `Project`, `Quote`, `CompanySettings`)
1. **Header Bar**: Minimal single-line command strip (`Archtech Operations`, Spotlight Search, `⌘K`, `Sheets ▾` probe drawer, `Focus [Job]`, `+ New Job`). Zero module tabs.
2. **Row 1 — 4 Vision-UI KPI Tiles**:
   - Contract Pipeline (`$k` + active build count)
   - Roof Footprint (`m²` + avg pitch°)
   - Fleet Readiness (`%` + conflict/blocker delta)
   - Open Enquiries (`$k` + active enquiry count)
   - Clicking any tile dynamically filters/spotlights matching builds across every visualization below.
3. **Row 2 — Signature Centerpiece Split**:
   - **Hero Specimen Card (Ref 1 + Ref 2)**: Luminous sapphire atmospheric card framing the currently spotlighted build's address, client, stage, real CAD polygon / isometric roof wireframe (`RoofSpecimenSvg`), **2×2 recessed inner metric cells** (Contract $, Area m², Pitch/Profile, Schedule/Roll-form), and direct **`Open Job Workspace →`** launch action.
   - **Synaptic Field Canvas (Ref 2 + Ref 3)**: Interactive concentric orbital core with crisp bottom telemetry readouts, fanning smooth golden & electric-cyan Bezier filaments to spatial build & enquiry nodes (zero stacked rectangular list cards!). Hovering illuminates the nerve path; clicking spotlights the build in the Hero card; double-clicking focuses `JobShell`.
   - **Readiness Arc & Dot-Matrix Card (Ref 1 + Ref 2)**: Smooth glowing semi-circular cyan-blue radial arc gauge with floating recessed `#060B28` percentage bar + signature **Dot-Matrix Equalizer Wave** representing deterministic workflow & schedule completion across all builds.
4. **Row 3 — Precision Analytics & Quantum Telemetry**:
   - **Pipeline & Footprint Spline Overview (Ref 1)**: Wide multi-stop electric-blue & cyan gradient cubic Bezier area chart plotting Contract Value `$k` and Footprint `m²` across builds with interactive node crosshair inspection.
   - **Recessed Equalizer Bars & 4 Gate Readouts (Ref 1)**: Deep `#060B28` chart well with crisp white vertical equalizer bars (`progressPercent` per build) + 4 mini-stat columns (`Geometry`, `Flashings`, `Orders`, `Quotes`) with electric-blue progress tracks.
   - **2D Neon Gate Matrix + Analog Schedule Dial (Ref 3)**: Pure glowing multi-hue pixel density matrix (`Build × Gate`) paired with horizontal gradient logistics progress meters and a glowing cyan needle gauge for **On-Schedule Index**.
