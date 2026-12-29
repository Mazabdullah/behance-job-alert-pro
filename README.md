# 🎨 Behance Job Alert Pro v1.6 (Hyper-Turbo Edition)

A Manifest V3 Chrome extension that monitors Behance freelance and full-time job listings (`behance.net/joblist`) in real time and surfaces an in-browser floating alert card with an audio chime, job details, and a 1-click **"View & Apply"** shortcut.

---

## ✨ Key Features

- **⚡ Hyper-Turbo Silent Polling (2s / 3s / 5s / 8s):** Checks fresh job listings in the background without reloading the tab or causing screen flicker.
- **🚀 Cache-Busting Requests (`_nocache=Date.now()`):** Bypasses edge CDN caching for live job discovery.
- **👁️ Live DOM `MutationObserver`:** Detects newly rendered job cards in the active Behance tab in real time.
- **🔔 In-Browser Floating Alert Card (`content.js` & `content.css`):** Displays a sleek overlay inside the Behance tab with job title, client/location, budget tag, and a direct **"View & Apply"** button.
- **🔊 Loud Alarm Studio (`chime.js` & `offscreen.js`):** Web Audio API chime presets (Crystal Bell, Cyber Pulse, Deep Sonar, etc.) with volume control and preview mode.
- **🎯 Keyword & Applied-Job Filtering:** Filter alerts by creative fields or job titles (e.g. `UI/UX`, `Motion Graphics`, `Packaging`) and optionally skip jobs you already applied to.

---

## 🚀 How to Install in Chrome

1. Clone or download this repository:
   ```bash
   git clone https://github.com/Mazabdullah/behance-job-alert-pro.git
   ```
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `behance-job-alert-pro` folder.

---

## 🧪 Quick Test

1. Open `https://www.behance.net/joblist` in Chrome.
2. Click the **Behance Job Alert Pro** icon in the toolbar and lock onto your active Behance tab.
3. Adjust your keyword filters or sound preset under **Filters** / **Settings**, then click **Test Loud Alarm** to preview the in-browser alert.
