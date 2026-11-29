<p align="center">
  <img src="./.github/assets/banner.webp" alt="meIDE AI Banner" width="100%" />
</p>
<div align="center">
  <img src="./.github/assets/icon.png" alt="meIDE AI Icon" width="84" height="84" />
  <h1>meIDE AI</h1>
  <p><strong>Private-First In-Device AI Code Editor & Terminal Workbench</strong></p>
  <p>พื้นที่เขียนโค้ด AI IDE และเทอร์มินัลในเครื่อง 100% ไร้การส่งโค้ดออกนอกเครื่อง</p>
  <p>
    [![Status](https://img.shields.io/badge/Status-Active%20v1.0.4-10b981?style=for-the-badge)](https://mecrafts.vercel.app/meide/)
    <a href="https://mecrafts.vercel.app/meide/"><img src="https://img.shields.io/badge/Web%20Studio-Open%20App-6366f1?style=for-the-badge&logo=vercel&logoColor=white" alt="Web Studio" /></a>
    <a href="https://github.com/methastrategy/meCraft"><img src="https://img.shields.io/badge/Monorepo-methastrategy%2FmeCraft-0f172a?style=for-the-badge&logo=github" alt="Monorepo" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-eab308?style=for-the-badge" alt="MIT License" /></a>
  </p>
</div>

> **Active Production Studio:** Available on Web ([https://mecrafts.vercel.app/meide/](https://mecrafts.vercel.app/meide/)) and Windows (`meide.exe` via [meCraft Releases](https://github.com/methastrategy/meCraft/releases)).

---

## 📌 Overview

Built-in code editor with file explorer, split Markdown preview, terminal, and in-device AI Copilot.

ตัวแก้ไขโค้ดพร้อมตัวจัดการไฟล์ พรีวิว Markdown เทอร์มินัล และ AI Copilot ในเครื่อง

### ✨ Capabilities

| English | ภาษาไทย |
| :--- | :--- |
| In-Browser & Desktop Code Workbench | พื้นที่เขียนโค้ดทั้งบนเว็บและเดสก์ท็อป |
| Integrated Terminal & Markdown Split Preview | เทอร์มินัลและพรีวิว Markdown ในตัว |
| 100% Client-Side File Handling | จัดการไฟล์ในเครื่อง 100% ไม่ส่งขึ้นคลาวด์ |

- **Supported Formats:** `TS` · `JS` · `MD` · `JSON` · `RS` · `HTML` · `CSS`
- **Privacy Standard:** 100% In-Device RAM Execution — zero cloud uploads, zero telemetry.
- **Repository Mirror:** [`methastrategy/meIde`](https://github.com/methastrategy/meIde) (synced from [`methastrategy/meCraft`](https://github.com/methastrategy/meCraft/tree/main/apps/meide))

---

## 🛠️ Build & Development

This studio shares workspace packages (`@mecraft/core-bridge`, `@mecraft/ui-tokens`, `@mecraft/studio-shell`) from the main **meCraft** monorepo. To install dependencies and run locally, clone the monorepo:

```bash
git clone https://github.com/methastrategy/meCraft.git
cd meCraft
npm install

# Run Web Dev Server
npm run dev --workspace=@mecraft/meide

# Typecheck
npm run typecheck --workspace=@mecraft/meide
```

---

## 📄 License

Licensed under the **[MIT License](LICENSE)** — Copyright (c) 2026 Metha / methastrategy.
