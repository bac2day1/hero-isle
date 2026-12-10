# 🏰 Hero Isle

**Co-op 3D Island Survival Tower Defense for 1–8 Players** — built on Three.js, KayKit stylized medieval-fantasy assets, 24 bespoke studio SFX, smart fog-honest AI teammates, and a dedicated **120 Hz LAN / 30 Hz Internet** authoritative Node.js server.

![Hero Isle Battle HUD](assets/screenshots/hero-battle.png)

---

## ✨ Highlights

- **Open-Ended 30–45 Min Expedition (No Auto-Win Timer):** Progress organically from **Tier 1 Outpost → Tier 2 Keep → Tier 3 Grand Citadel** — unlocking Frost & Cannon Towers, **Arcane Spire** (4-target chain lightning), **Sanctuary Shrine** (heals heroes & repairs walls/towers), **Siege Catapult** (17u fiery cluster boulders), and Hero Mastery Lv 1–20.
- **4-Phase WoW-Style Raid Boss (*The Obsidian Colossus*):** A multi-minute, squad-wide encounter with physical 3D FX Lab telegraphs — Frontal Seismic Cleave & 3D Obsidian Pillars → Line-of-Sight Cataclysm & Adds → Runic Shield Crystals & ≥50% Squad Meteor Soak → Rotating Lava Fissures — followed by the Extraction Finale & optional **Fight to the Death** high-score mode.
- **Team Tactical Debrief & Same-Seed Rematch:** Every wipe opens a Milestone Timeline, automatic Root-Cause Diagnosis, 3 Next-Run Strategy tips, missed XP gem tracker, and 1-click **Rematch Same Island Seed**.
- **1–8 Player Co-op + Smart AI Teammates:** Play Solo, Duo, 4x, 6x, or 8x with friends on LAN/Online or fill seats with fog-honest AI bots that obey `F1–F5` commands and execute Raid Boss mechanics (hiding behind pillars, soaking meteors, breaking crystals).
- **13 Distinct Heroes across 3 Classes:** Knight, Paladin, Barbarian, Ranger, Marksman, Rogue, Ninja, Mage, Witch, Necromancer, Spark Mage, Druid, and Vampire — each with a unique crest, passive, basic attack, and kill effect.
- **True Tower-Defense Maze Pathing:** Mobs path around open walls & towers toward nearby heroes and the Command Post — only breaching walls if you completely seal the base off.
- **≥ 50% Squad Checks on Elites & Portals:** Mini-Bosses (*Bone Ravager*, *Crypt Frostlord*, *Plague Necrolord*) and the Boss Golem activate **Overwhelming Ward** against solo cheese; sealing portals demands a squad rally against a guardian counter-surge.
- **Dynamic Replayability Every Run:** 4 Difficulty Tiers (`Casual` → `Nightmare`), 5 Wave Mutators, 4 Permanent Relic Blessings, and 6 Dynamic Island Events (*Blood Moon*, *Blizzard Squall*, *Ancient Relic*, *Golden Tide*, *Rift Surge*, *Titan March*) with live atmospheric sky & lighting shifts.
- **144+ FPS 4K Client + 120 Hz Dedicated Server:** Binary delta snapshots, dynamic resolution scaling, distance-LOD crowd throttling, and tiered distant-mob AI calibrated up to **2,550+ simultaneous mobs** (`~2.9 ms/tick` for 1,000 mobs + 200 towers).
- **24 Mastered Studio SFX + Adaptive Orchestral Music:** Tactile medieval-fantasy audio bank paired with dynamic multi-stem combat music.
- **Zero-Friction Accounts:** Instant HttpOnly Guest cookies, cryptographic ECDSA P-256 **WebAuthn Passkeys**, optional **Google Sign-In**, match history, and 12 achievements.

| Live Battlefield Homepage | Hero Picker & Difficulty |
|---|---|
| ![Hero Isle Homepage](assets/screenshots/hero-homepage.png) | ![Hero Isle Hero Picker](assets/screenshots/hero-picker.png) |

---

## 🚀 30-Second Quick Start (Server & LAN Clients)

### Prerequisites
- **Node.js 20+** (`node -v`)

### 1. Start the Dedicated Server

**Windows (1-click):**
```bat
start-lan.bat
```

**macOS / Linux:**
```bash
chmod +x start-lan.sh
./start-lan.sh
```

**Manual:**
```bash
npm install
HOST=0.0.0.0 PORT=8095 npm start
```

### 2. Join from Any Browser on Your LAN
1. Open **`http://localhost:8095/play.html`** on the host machine (or **`http://localhost:8095/`** for the Showcase hub).
2. Click **⚔ Start a Run → 🏠 Host Room** (LAN 120Hz or Internet 30Hz).
3. Copy the one-click **LAN Invite Link** (e.g. `http://192.168.1.42:8095/play.html?join=ABCD`) and send it to friends on your Wi-Fi / LAN — zero client install required!

### Optional Configuration (`.env`)
```env
PORT=8095
HOST=0.0.0.0
# Optional: enable Google Sign-In alongside Guest cookies & Passkeys
GOOGLE_CLIENT_ID=your-oauth-client-id.apps.googleusercontent.com
# Set DEDICATED=0 only if you want legacy host-browser relay mode
DEDICATED=1
```

---

## 📁 Project Structure

```
hero-isle/
├── server/     # Dedicated 120 Hz LAN / 30 Hz Internet server + WebAuthn accounts
├── sim/        # Shared headless deterministic simulation (world-gen, combat, flow)
├── client/     # Modular 3D game client (Three.js VAT crowd engine, combat, UI, lobby)
├── public/     # Player entry points (play.html, index.html, lan-readiness.html, sfx-shopping-list.html)
├── labs/       # FX Lab & interactive design showcases
├── archive/    # Historical pitch & dev harnesses
├── assets/     # KayKit 3D models, textures, spatial SFX & biome ambience
├── vendor/     # Three.js & addons
├── tools/      # Headless balance & pacing simulators
└── tests/      # 40 automated tests (npm test)
```

---

## 🎮 Controls

| Key | Action |
|---|---|
| `WASD` / `Click` | Move hero (auto-attacks nearest target) |
| `Q` / `E` / `R` | Cast Hero Abilities (`T` toggles auto-cast) |
| `F` | Harvest resource node · Build site · Open chest · Seal portal (8s ritual + Hyper-Spawn) |
| `B` | Place Command Post / Open Castle Build & Base Upgrades |
| `P` / `V` / `C` | Perks (`P`) · Battle Gadgets (`V`, quick-use `6–0`) · Helper Bots (`C`) |
| `Y` | **Squad Recall** — beams all living AI teammates to your side (2:00 cooldown) |
| `G` | Drop carried resources |
| `L` | Toggle Compact / Expanded Party & Objectives Frame |
| `F1–F5` | Command AI Squad (`Auto` · `Focus` · `Defend` · `Gather` · `Rally`) |
| `M` | Toggle Full Island Map |
| `Drag` / `Wheel` | Orbit camera / Zoom |

---

## 📊 Interactive Companion Dashboards

When the server is running (`http://localhost:8095`), explore the full producer & engineering suite:

- **Play Hero Isle:** `http://localhost:8095/play.html`
- **LAN Readiness & Overnight Audit Report:** `http://localhost:8095/lan-readiness.html`
- **Showcase Landing Page:** `http://localhost:8095/index.html`
- **58-SFX & Biome Audio Studio:** `http://localhost:8095/sfx-shopping-list.html`
- **Championship Debrief & Showcase Lab:** `http://localhost:8095/showcase-lab.html`
- **FX Lab:** `http://localhost:8095/fx.html`

---

## 🧪 Automated Testing & Balance Calibration

Run the full 40-test automated suite (WebAuthn Passkeys, security hardening, netcode delta/reconciliation, 120 Hz dedicated server, True TD maze pathing, and ≥50% boss squad checks):

```bash
npm test
```

Run the 14-scenario 20-minute Novice / Pro / Strife balance simulator:

```bash
node tools/sim-20min.mjs
```

Run the 120 Hz crowd stress benchmark (up to 3,000 mobs + 300 active towers):

```bash
node tools/calibrate-balance.mjs
```
