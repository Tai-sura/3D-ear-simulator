# 3D Human Ear & Auditory Mechanics Simulator (HKDSE)

Interactive bilingual (**繁體中文 / English**) 3D anatomical and physics simulator built for **HKDSE Biology** and **HKDSE Physics (Wave Motion & Medical Physics)**.

- **Live Demo**: https://tai-sura.github.io/3D-ear-simulator/
- **License**: [CC BY-SA 4.0](./LICENSE)

## Educational Modules

1. **3D Anatomy (`3D 解剖`)**
   - 23 inspectable anatomical structures across Outer Ear, Middle Ear, Inner Ear, and Temporal/Cartilage Housing, with HKDSE subject filters (**All / Both Phy+Bio / Bio**).
   - Coronal cutaway, full exterior, X-ray mode, 3D explode slider, interactive leader-line labels, and a procedural **Microscopic Organ of Corti** view (radial shearing stereocilia, IHC vs OHC morphology, and excitatory synaptic firing).
2. **① Signal Transduction (`訊號轉換`)**
   - Step-by-step animated chain from airborne sound pressure waves → tympanic membrane → ossicular lever → oval window → cochlear traveling wave & hair cell depolarization → CN VIII auditory nerve → lazy-loaded temporal lobe auditory cortex.
3. **② Pressure Amplification & dB (`壓強與分貝`)**
   - Interactive HKDSE lever & area amplification calculator ($20 \times 1.3 = 26\times$, $\approx +28.3\text{ dB}$), logarithmic sound intensity level $\text{dB (SIL)} = 10\log_{10}(I/I_0)$, everyday source presets, inverse-square distance drop ($-6\text{ dB}$ per doubled distance), and equal-loudness approximation curves (dB SPL).
4. **③ Cochlear Frequency Map (`頻率分辨`)**
   - Unrolled 3-chamber cochlea coupled with a Greenwood-mapped 3D traveling wave (high frequencies near stiff narrow base, low frequencies near flexible wide apex), dual-frequency comparison, and speech consonant sensitivity notes.
5. **Pathology & Self-Quiz (`病理與自測`)**
   - Conductive vs sensorineural hearing loss, Eustachian tube pressure scenarios (ascent bulge vs descent retraction + swallow equalize), illustrative clinical audiogram (dB HL) with educational disclaimer, and 12 HKDSE Physics/Biology self-check questions.

## Development & Verification

```bash
npm install
npm run dev
npm run build
node scripts/verify_content_regression.mjs
node scripts/verify_site_check.mjs
```

## Asset & Voice Provenance

| Asset | Source / Tool | License / Notes |
|---|---|---|
| `public/models/human_ear.glb`, `public/models/brain_cortex.glb`, `public/textures/pinna_thickness.png` | Derived from [Z-Anatomy](https://www.z-anatomy.com/) / BodyParts3D (DBCLS) | CC BY-SA 4.0 |
| `public/draco/*` | Google Draco (`three/examples/jsm/libs/draco/gltf/`) | Apache-2.0 |
| `public/audio/tour_zh/*.mp3`, `public/audio/tour_en/*.mp3` | Synthesized with MiniMax `speech-2.8-hd` (`Cantonese_ProfessionalHost (F)` / `WiseScholar`) | Included for non-commercial & open educational distribution under repo terms |
