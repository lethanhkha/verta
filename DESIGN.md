# Design System: Verta — Obsidian Studio (Sidebar Rail Workspace)
**Project ID:** 7699414515831306023
**Design System Asset:** `assets/b8c9a8756e5748ae864be23b2f740aff`
**Primary Reference Screens:**
- `11e8afe6e59e41889a01a680c90f7fd2` — Sidebar Rail Workspace (with Account & Quota Widget)
- `9f85b7447b3f4f62bff509e616c6d042` — Authentication Modal (Đăng nhập / Đăng ký)

## 1. Visual Theme & Atmosphere
Verta evokes a precision **studio workbench**: quiet, dark, distraction-free, and engineered for high-frequency file conversion workflows. Inspired by VERT.sh, Raycast, and Linear Dark, the atmosphere balances **refined dark-mode minimalism** with **restrained glassmorphism**. Zero ads, zero aggressive upsells, and unmistakable local-first privacy signals give users immediate confidence that heavy files and sensitive documents stay fast and safe on their machine.

## 2. Color Palette & Roles
* **Deep Obsidian Canvas (`#0B0D12`):** Primary full-viewport backdrop that reduces eye strain and grounds the workspace.
* **Translucent Obsidian Glass (`#141821` at 80% opacity):** Elevated surface for the Sidebar Rail, dropzone, queue cards, and modal dialogs, paired with soft backdrop blur.
* **Elevated Popover Slate (`#1A1F2B` at 90% opacity):** Higher layer for menus, format dropdowns, and interactive drawers.
* **Studio Hairline Border (`rgba(255, 255, 255, 0.08)`):** Razor-thin structural separation between layers instead of heavy drop shadows.
* **Electric Violet Accent (`#8B5CF6`) / Electric Indigo (`#6366F1`):** Primary action color for main CTAs ("Đăng nhập", "Tạo tài khoản", "Tải tất cả .ZIP"), active navigation rail items, focus rings, and drag-over borders.
* **Emerald Pulse (`#10B981`):** Dedicated to live **Local Engine Connected** status indicators, completed conversion checkmarks, and Argon2id/privacy reassurance cues.
* **Warm Amber Highlight (`#F59E0B`):** Reserved for large-file (1GB+) status tags, subtle Cloud fallback notices, and understated "Pro • Sắp ra mắt" roadmap badges.
* **Crisp Snow Text (`#F8FAFC`):** Primary headlines, filenames, and active controls for high contrast.
* **Cool Slate Metadata (`#94A3B8`):** File extensions, sizes, timestamps, and secondary helper copy.
* **Muted Graphite (`#475569`):** Disabled states and ultra-subtle captions.
* **Coral Error (`#EF4444`):** Validation errors, quota warnings, and destructive actions.

## 3. Typography Rules
* **Headline Display (`Geist`, 600 SemiBold):** Geometric headings with tight negative letter-spacing (`-0.01em` to `-0.02em`) that feel compact and engineered.
* **Interface & Body (`Inter`, 400 Regular / 500 Medium / 600 SemiBold):** Crisp legibility across dense queue rows, navigation pills, and Vietnamese diacritics.
* **Numeric Alignment (`tabular-nums`):** Mandatory on all file sizes (`842 MB`), conversion percentages (`84%`), daily Cloud quota counters (`3/20`), and DPI readouts so live updates never jitter.
* **Small Badges (`11px`, 500 Medium, `+0.02em` tracking):** Clean uppercase pill labels such as `FREE`, `LOCAL`, `CLOUD`, `300 DPI`.

## 4. Component Stylings
* **Buttons:**
  * *Primary:* Solid Electric Violet (`#8B5CF6`) or Indigo (`#6366F1`) fill, crisp white text, subtly rounded corners (`8px`), gentle top inner highlight, brightening smoothly on hover.
  * *Secondary / Outlined:* Transparent or whisper-light fill (`rgba(255, 255, 255, 0.04)`) with a hairline border (`rgba(255, 255, 255, 0.08)`), snow text.
* **Cards & Containers:** Generously rounded corners (`16px`), translucent Obsidian Glass (`#141821` at 80% opacity), backdrop blur (`16px`), crisp hairline border, flat elevation relying on contrast and border precision.
* **Inputs & Forms:** Deep recessed fill (`#0F1219`), hairline border (`rgba(255, 255, 255, 0.10)`), subtly rounded corners (`8px`), soft violet focus ring.
* **Account & Quota Widget (Sidebar Bottom):** Compact glass card displaying Guest/User status, `FREE` pill badge, razor-thin violet daily Cloud quota progress bar, `"Local / WASM không giới hạn"` caption, outlined `"Đăng nhập / Đăng ký"` button, and understated muted `"Gói Pro • Sắp ra mắt"` pill.
* **Auth Modal:** Centered translucent glass card (`#141821` at 90% opacity) over a softly blurred Obsidian backdrop with segmented `"Đăng nhập" | "Đăng ký"` switcher, zero social OAuth buttons, Emerald shield privacy note (`Argon2id`), and quiet guest continuation link.
* **Conversion Queue Rows:** Horizontal rows separated by faint hairline dividers with format route badges, size-reduction readouts, and a razor-thin `2px` glowing progress bar anchored along the bottom edge.

## 5. Layout Principles
* **Two-Zone Sidebar Rail Workspace:** A fixed, calm left **Sidebar Rail** houses the Verta wordmark, quick tool navigation (Auto-Detect, Image Studio, Word → PNG, Google Docs Multi-Tab, Split PDF 1GB, Merge/Compress PDF, Unlock PDF, TXT → Word), and the anchored bottom **Account & Quota Widget**. The expansive right **Workspace Canvas** dedicates breathing room to the top engine-status bar (`Local Engine Connected` / `Cloud Mode`), the centered Smart Drop Zone (with inline Google Docs link input), and the clean Conversion Queue Stack.
* **Rhythm & Whitespace:** Disciplined spacing scale (`8px` compact controls, `16px` standard card padding and gutters, `24px` outer workspace margins and dropzone padding) keeps dense utilities feeling airy, balanced, and effortless to scan.
* **Responsive Collapse:** On tablet/mobile viewports, the left Sidebar Rail collapses cleanly into a compact drawer/top bar while preserving the full-width dropzone and queue stack.
