// Behance Job Alert Pro - Content Script v1.4.0
// High-precision single-tab monitoring with top-4 box analysis, green applied-tag detection, and creative fields keyword matching.

(function () {
  let isTargetTab = false;
  let myTabId = null;
  let knownJobIds = new Set();
  let alreadyAlertedIds = new Set();
  let isSessionBaselineReady = false;
  let audioCtx = null;
  let autoRefreshTimer = null;
  let scanIntervalTimer = null;
  let turboIntervalTimer = null;
  let isTurboFetching = false;
  let titleFlashInterval = null;
  let statusPillEl = null;
  let isScanRunning = false;
  let domObserver = null;
  let domObserverDebounce = null;
  const originalDocumentTitle = document.title;

  let settings = {
    isMonitoringActive: true,
    turboMode: true,
    turboInterval: 2, // seconds: Ultra-fast 2s silent background scan (Hyper-Turbo)
    soundEnabled: true,
    volume: 0.85,
    inBrowserPopup: true,
    ignoreApplied: true,
    autoRefresh: false, // fallback full reload
    refreshInterval: 60, // seconds
    keywordFilter: "",
    lockToSpecificTab: true,
    targetTabId: null
  };

  // 1. Initialize by asking background whether THIS tab is the target tab
  try {
    chrome.runtime.sendMessage({ action: "GET_CURRENT_TAB_INFO" }, (response) => {
      if (chrome.runtime.lastError || !response) return;

      myTabId = response.tabId;
      if (response.settings) {
        settings = { ...settings, ...response.settings };
      }

      // Determine if this tab is the active target tab
      if (settings.lockToSpecificTab) {
        isTargetTab = Boolean(response.isTarget);
      } else {
        isTargetTab = true; // All Behance joblist tabs if lock is disabled
      }

      if (isTargetTab) {
        console.log(`[Behance Alert Pro] 🎯 THIS TAB (ID: ${myTabId}) is the ACTIVE Target Tab.`);
        activateMonitoring();
      } else {
        console.log(`[Behance Alert Pro] 💤 THIS TAB (ID: ${myTabId}) is DORMANT. Active target is Tab ID: ${response.targetTabId}`);
        deactivateMonitoring();
      }
    });
  } catch {}

  // Listen for target tab changes or scan commands
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || !request.action) return false;

    if (request.action === "TARGET_TAB_CHANGED") {
      if (myTabId && request.targetTabId === myTabId) {
        console.log(`[Behance Alert Pro] 🎯 Activated as new target tab!`);
        isTargetTab = true;
        activateMonitoring();
      } else {
        console.log(`[Behance Alert Pro] 💤 Deactivated (another tab was selected).`);
        isTargetTab = false;
        deactivateMonitoring();
      }
      sendResponse({ status: "handled" });
      return false;
    }

    if (request.action === "SCAN_FOR_JOBS") {
      if (isTargetTab) {
        scanForJobs();
        sendResponse({ status: "scanned" });
      } else {
        sendResponse({ status: "dormant_tab" });
      }
      return false;
    }

    if (request.action === "DISPLAY_IN_BROWSER_POPUP") {
      if (request.job) {
        displayInBrowserPopup(request.job);
      }
      sendResponse({ status: "displayed" });
      return false;
    }

    if (request.action === "UPDATE_SETTINGS") {
      settings = { ...settings, ...request.settings };
      if (isTargetTab) {
        setupTurboCheck();
        setupAutoRefresh();
      }
      sendResponse({ status: "settings_updated" });
      return false;
    }

    return false;
  });

  // Activate monitoring on this tab
  function activateMonitoring() {
    isSessionBaselineReady = false;
    alreadyAlertedIds.clear();

    chrome.storage.local.get(["knownJobIds"], (data) => {
      if (data.knownJobIds && Array.isArray(data.knownJobIds)) {
        data.knownJobIds.forEach((id) => knownJobIds.add(id));
      }

      createStatusPill();
      setupTurboCheck();
      setupAutoRefresh();
      setupLiveDomObserver();

      // Clear existing scan interval if any
      if (scanIntervalTimer) clearInterval(scanIntervalTimer);

      // Initial scan
      scanForJobs();

      // Periodic check every 1.5 seconds for dynamic DOM additions
      scanIntervalTimer = setInterval(() => {
        if (isTargetTab && settings.isMonitoringActive) {
          scanForJobs();
        }
      }, 1500);
    });
  }

  // Live DOM MutationObserver to catch React/SPA job card insertions in milliseconds
  function setupLiveDomObserver() {
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    if (!isTargetTab || settings.isMonitoringActive === false) return;

    try {
      const targetNode = document.querySelector("main") || document.body;
      if (!targetNode) return;

      domObserver = new MutationObserver(() => {
        if (domObserverDebounce) clearTimeout(domObserverDebounce);
        domObserverDebounce = setTimeout(() => {
          if (isTargetTab && settings.isMonitoringActive) {
            scanForJobs();
          }
        }, 300);
      });

      domObserver.observe(targetNode, {
        childList: true,
        subtree: true
      });
      console.log("[Behance Alert Pro] ⚡ Live DOM Observer attached (sub-second reaction).");
    } catch (e) {
      console.warn("[Behance Alert Pro] Observer setup error:", e);
    }
  }

  // Deactivate monitoring on this tab
  function deactivateMonitoring() {
    isSessionBaselineReady = false;
    alreadyAlertedIds.clear();
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    if (domObserverDebounce) {
      clearTimeout(domObserverDebounce);
      domObserverDebounce = null;
    }
    if (turboIntervalTimer) {
      clearInterval(turboIntervalTimer);
      turboIntervalTimer = null;
    }
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (scanIntervalTimer) {
      clearInterval(scanIntervalTimer);
      scanIntervalTimer = null;
    }
    if (titleFlashInterval) {
      clearInterval(titleFlashInterval);
      titleFlashInterval = null;
      document.title = originalDocumentTitle;
    }
    if (statusPillEl) {
      statusPillEl.remove();
      statusPillEl = null;
    }
  }

  // Restore document title when user views/focuses tab
  window.addEventListener("focus", () => {
    if (titleFlashInterval) {
      clearInterval(titleFlashInterval);
      titleFlashInterval = null;
      document.title = originalDocumentTitle;
    }
  });

  function flashTabTitle(jobTitle) {
    if (titleFlashInterval) clearInterval(titleFlashInterval);
    let toggle = false;
    const shortTitle = (jobTitle || "Job").slice(0, 24);
    titleFlashInterval = setInterval(() => {
      document.title = toggle ? `🔔 (1) NEW: ${shortTitle}` : `⚡ ${originalDocumentTitle}`;
      toggle = !toggle;
    }, 900);
  }

  // ==========================================
  // HYPER-TURBO MODE: ZERO-NETWORK LIVE RADAR SCAN (SUB-SECOND REACTION)
  // ==========================================
  function setupTurboCheck() {
    if (turboIntervalTimer) {
      clearInterval(turboIntervalTimer);
      turboIntervalTimer = null;
    }

    if (isTargetTab && settings.isMonitoringActive && settings.turboMode !== false) {
      const intervalSec = Math.max(2, settings.turboInterval || 2);
      console.log(`[Behance Alert Pro] ⚡ Live Turbo Mode ACTIVE! Zero-network DOM scanning every ${intervalSec}s.`);

      // Initial quick run
      setTimeout(() => {
        if (isTargetTab && settings.isMonitoringActive && settings.turboMode !== false) {
          runTurboLiveScan();
        }
      }, 500);

      turboIntervalTimer = setInterval(() => {
        if (!settings.isMonitoringActive || !isTargetTab || settings.turboMode === false) return;
        runTurboLiveScan();
      }, intervalSec * 1000);
    }
  }

  // Hyper-Turbo Live DOM Scan (Zero network traffic, zero Cloudflare rate limits, zero HTTP 429/403 errors)
  function runTurboLiveScan() {
    if (!isTargetTab || settings.isMonitoringActive === false || settings.turboMode === false) return;
    if (isTurboFetching) return;
    isTurboFetching = true;

    try {
      // Subtle heartbeat on status pill
      if (statusPillEl) {
        statusPillEl.classList.add("turbo-ping");
        setTimeout(() => statusPillEl && statusPillEl.classList.remove("turbo-ping"), 650);
      }

      // High-precision live DOM scan (Instant React SPA card extraction)
      const currentJobs = extractJobsFromDOM(document);
      if (currentJobs && currentJobs.length > 0) {
        processDiscoveredJobs(currentJobs, true);
      }
    } catch {
      // Silently handled - zero console pollution
    } finally {
      isTurboFetching = false;
    }
  }

  // Auto-Refresh handler (Fallback full reload if enabled)
  function setupAutoRefresh() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }

    if (isTargetTab && settings.isMonitoringActive && settings.autoRefresh && settings.refreshInterval >= 15) {
      console.log(`[Behance Alert Pro] Auto-refresh fallback set for every ${settings.refreshInterval}s`);
      autoRefreshTimer = setInterval(() => {
        if (!settings.isMonitoringActive || !isTargetTab) return;
        // Do not reload if user is currently typing in an input
        const active = document.activeElement;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
          console.log("[Behance Alert Pro] Skipping reload - user is typing");
          return;
        }
        console.log("[Behance Alert Pro] Auto-refreshing target Behance tab...");
        window.location.reload();
      }, settings.refreshInterval * 1000);
    }
  }

  // Floating Status Pill at bottom-right
  function createStatusPill() {
    if (document.getElementById("behance-alert-status-pill")) return;

    statusPillEl = document.createElement("div");
    statusPillEl.id = "behance-alert-status-pill";
    statusPillEl.className = "behance-alert-status-pill";
    statusPillEl.title = "Behance Job Alert Pro - Click to test alert sound & popup!";
    statusPillEl.innerHTML = `
      <span class="pill-dot"></span>
      <span class="pill-text">Alert Pro: Initializing...</span>
    `;

    statusPillEl.addEventListener("click", () => {
      displayInBrowserPopup({
        id: "test-" + Date.now(),
        title: "Test Alert: Sound & Popup Working!",
        client: "Behance Alert Pro",
        location: "Remote",
        budget: "US$ 500 - 1,000",
        postedTime: "Just now",
        isTest: true
      });
    });

    document.body.appendChild(statusPillEl);
  }

  function updateStatusPill(jobCount, topTitle, isTurbo = false) {
    if (!statusPillEl) createStatusPill();
    if (!statusPillEl) return;

    const shortTitle = topTitle ? (topTitle.length > 20 ? topTitle.slice(0, 20) + "..." : topTitle) : "Waiting...";
    const textEl = statusPillEl.querySelector(".pill-text");
    if (textEl) {
      const intervalSec = settings.turboInterval || 2;
      const isHyper = intervalSec <= 3;
      const modeText = settings.turboMode !== false ? (isHyper ? `⚡ Hyper (${intervalSec}s)` : `⚡ Turbo (${intervalSec}s)`) : "Normal";
      textEl.innerText = `${modeText} | ${jobCount} Jobs | Top: "${shortTitle}"`;
    }
  }

  // Unlock Web Audio Context on any user gesture to defeat browser autoplay restrictions
  function unlockAudioContext() {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume();
      }
    } catch {}
  }
  ["click", "keydown", "pointerdown", "touchstart"].forEach((evt) => {
    window.addEventListener(evt, unlockAudioContext, { once: false, passive: true });
  });

  // Loud Notification Sound Player (Multi-tier playback: Background offscreen + Web Audio fallback)
  function playNotificationChime() {
    if (!settings.soundEnabled || !settings.isMonitoringActive) return;

    const vol = typeof settings.volume === "number" ? settings.volume : 0.85;
    const tone = settings.soundTone || "crystal";

    // 1. Tell background service worker to play via offscreen document (zero autoplay restrictions!)
    try {
      chrome.runtime.sendMessage({
        action: "PLAY_ALERT_SOUND",
        volume: vol,
        tone: tone
      }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch {}

    // 2. Also attempt local playback
    if (tone === "crystal") {
      try {
        if (typeof LOUD_CHIME_URI !== "undefined" && LOUD_CHIME_URI) {
          const audio = new Audio(LOUD_CHIME_URI);
          audio.volume = Math.max(0.1, Math.min(1.0, vol));
          audio.play().catch(() => playWebAudioChime(vol, "crystal"));
          return;
        }
      } catch {}
    }

    playWebAudioChime(vol, tone);
  }

  function playWebAudioChime(vol, tone = "crystal") {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume();
      }

      const now = audioCtx.currentTime;

      if (tone === "paun") {
        // Iconic 4-Pulse Loud Klaxon / Car Horn: "PAUN! PAUN! PAUN! PAUN!"
        const hornFilter = audioCtx.createBiquadFilter();
        hornFilter.type = "lowpass";
        hornFilter.frequency.setValueAtTime(2200, now);
        hornFilter.connect(audioCtx.destination);

        [0, 0.15, 0.30, 0.45].forEach((offset) => {
          const osc1 = audioCtx.createOscillator();
          const osc2 = audioCtx.createOscillator();
          const gain = audioCtx.createGain();

          osc1.type = "sawtooth";
          osc1.frequency.setValueAtTime(435, now + offset);

          osc2.type = "sawtooth";
          osc2.frequency.setValueAtTime(580, now + offset);

          gain.gain.setValueAtTime(0.001, now + offset);
          gain.gain.linearRampToValueAtTime(vol * 0.75, now + offset + 0.015);
          gain.gain.setValueAtTime(vol * 0.75, now + offset + 0.085);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.125);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(hornFilter);

          osc1.start(now + offset);
          osc2.start(now + offset);
          osc1.stop(now + offset + 0.125);
          osc2.stop(now + offset + 0.125);
        });
      } else if (tone === "cyber") {
        const osc1 = audioCtx.createOscillator();
        const osc2 = audioCtx.createOscillator();
        const gain = audioCtx.createGain();

        osc1.type = "sawtooth";
        osc1.frequency.setValueAtTime(523.25, now);
        osc1.frequency.exponentialRampToValueAtTime(1046.5, now + 0.25);

        osc2.type = "sine";
        osc2.frequency.setValueAtTime(659.25, now);
        osc2.frequency.exponentialRampToValueAtTime(1318.5, now + 0.3);

        gain.gain.setValueAtTime(vol * 0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(audioCtx.destination);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.45);
        osc2.stop(now + 0.45);
      } else if (tone === "urgent") {
        [0, 0.1, 0.2].forEach((offset, idx) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(987.77 + idx * 220, now + offset);
          gain.gain.setValueAtTime(vol * 0.7, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);

          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.08);
        });
      } else if (tone === "radar") {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.5);

        gain.gain.setValueAtTime(vol * 0.8, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.65);
      } else {
        // Bell 1: High crisp tone
        const osc1 = audioCtx.createOscillator();
        const gain1 = audioCtx.createGain();
        osc1.type = "sine";
        osc1.frequency.setValueAtTime(987.77, now);
        gain1.gain.setValueAtTime(vol * 0.9, now);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc1.connect(gain1);
        gain1.connect(audioCtx.destination);
        osc1.start(now);
        osc1.stop(now + 0.4);

        // Bell 2: Higher chime tone
        const osc2 = audioCtx.createOscillator();
        const gain2 = audioCtx.createGain();
        osc2.type = "triangle";
        osc2.frequency.setValueAtTime(1318.51, now + 0.08);
        gain2.gain.setValueAtTime(vol * 0.95, now + 0.08);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        osc2.connect(gain2);
        gain2.connect(audioCtx.destination);
        osc2.start(now + 0.08);
        osc2.stop(now + 0.65);
      }
    } catch {}
  }

  // Floating Alert Container
  function getOrCreateAlertContainer() {
    let container = document.getElementById("behance-alert-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "behance-alert-container";
      container.className = "behance-alert-container";
      document.body.appendChild(container);
    }
    return container;
  }

  // Display In-Browser Notification Card
  function displayInBrowserPopup(job) {
    if (!settings.inBrowserPopup || !settings.isMonitoringActive) return;

    const container = getOrCreateAlertContainer();

    // Prevent duplicate alert card for the same job
    if (container.querySelector(`[data-job-id="${job.id}"]`)) return;

    playNotificationChime();
    flashTabTitle(job.title);

    if (statusPillEl) {
      statusPillEl.classList.add("pill-new");
      setTimeout(() => statusPillEl && statusPillEl.classList.remove("pill-new"), 6000);
    }

    const card = document.createElement("div");
    card.className = "behance-alert-card";
    card.setAttribute("data-job-id", job.id);

    card.innerHTML = `
      <div class="behance-alert-header">
        <span class="behance-alert-badge">
          <span class="ping-dot"></span>
          ${job.isTest ? "Test Alert" : "🔔 New Behance Job"}
        </span>
        <button class="behance-alert-close" title="Dismiss">&times;</button>
      </div>
      <h3 class="behance-alert-title">${escapeHtml(job.title)}</h3>
      <div class="behance-alert-meta">
        ${job.client ? `<span class="behance-alert-client">${escapeHtml(job.client)}</span>` : ""}
        ${job.client && job.location ? `<span class="behance-alert-divider">•</span>` : ""}
        ${job.location ? `<span>${escapeHtml(job.location)}</span>` : ""}
        ${job.budget ? `<span class="behance-alert-budget">${escapeHtml(job.budget)}</span>` : ""}
        ${job.postedTime ? `<span class="behance-alert-time">${escapeHtml(job.postedTime)}</span>` : ""}
      </div>
      <div class="behance-alert-actions">
        <button class="behance-alert-btn-apply" id="alert-action-${job.id}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
            <polyline points="15 3 21 3 21 9"></polyline>
            <line x1="10" y1="14" x2="21" y2="3"></line>
          </svg>
          View & Apply
        </button>
        <button class="behance-alert-btn-dismiss">Dismiss</button>
      </div>
      <div class="behance-alert-progressbar"></div>
    `;

    const closeBtn = card.querySelector(".behance-alert-close");
    const dismissBtn = card.querySelector(".behance-alert-btn-dismiss");
    const applyBtn = card.querySelector(`#alert-action-${job.id}`);

    let autoDismissTimer = null;
    const removeAlert = () => {
      if (autoDismissTimer) clearTimeout(autoDismissTimer);
      card.classList.remove("show");
      setTimeout(() => card.remove(), 400);
    };

    closeBtn.addEventListener("click", removeAlert);
    dismissBtn.addEventListener("click", removeAlert);

    applyBtn.addEventListener("click", () => {
      // 1. Try to find and click element on the live page
      let liveTarget = null;
      if (job.domElement && document.contains(job.domElement)) {
        liveTarget = job.domElement;
      } else {
        const liveJobs = extractJobsFromDOM(document);
        const match = liveJobs.find((j) => j.id === job.id || j.title === job.title);
        if (match && match.domElement) liveTarget = match.domElement;
      }

      if (liveTarget && typeof liveTarget.click === "function") {
        liveTarget.scrollIntoView({ behavior: "smooth", block: "center" });
        liveTarget.click();
      } else {
        // If not in live DOM yet (Turbo detected it seconds before React rendered), open link or reload
        if (job.link && job.link !== window.location.href && !job.link.endsWith("/joblist")) {
          window.location.href = job.link;
        } else {
          window.location.reload();
        }
      }
      removeAlert();
    });

    container.appendChild(card);

    requestAnimationFrame(() => {
      card.classList.add("show");
    });

    // Auto dismiss after 14s
    autoDismissTimer = setTimeout(() => {
      if (card.parentNode) removeAlert();
    }, 14000);
  }

  function escapeHtml(text) {
    if (!text) return "";
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // Generate deterministic normalized ID from title & client or URL
  function generateJobId(title, client, link) {
    if (link) {
      const urlMatch = link.match(/\/job(?:list)?\/([0-9a-zA-Z_-]{5,})/i) || link.match(/[?&]jobId=([0-9a-zA-Z_-]+)/i);
      if (urlMatch && urlMatch[1] && !["joblist", "search", "freelance"].includes(urlMatch[1].toLowerCase())) {
        return "job_" + urlMatch[1];
      }
    }

    const cleanTitle = (title || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 45);
    const cleanClient = (client || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 25);
    const raw = cleanTitle + "_" + cleanClient;

    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = ((hash << 5) - hash) + raw.charCodeAt(i);
      hash |= 0;
    }
    return "job_" + Math.abs(hash);
  }

  // Check if a job is old (posted days, weeks, or months ago; keep fresh hours & minutes)
  function isOldJob(job) {
    const timeStr = (job.postedTime || "").toLowerCase();
    return (
      timeStr.includes("day") ||
      timeStr.includes("yesterday") ||
      timeStr.includes("week") ||
      timeStr.includes("month") ||
      timeStr.includes("applied on")
    );
  }

  // ==========================================
  // DOM EXTRACTION & TOP BOXES ANALYSIS
  // ==========================================

  // Check if an element represents an "Applied" job
  function checkIfApplied(element) {
    if (!element) return false;
    const text = (element.innerText || element.textContent || "").toLowerCase();

    // Check textual indicator: "applied", "applied on", etc.
    if (text.includes("applied")) {
      return true;
    }

    // Check aria-label or title attributes
    const hasAppliedAttr = element.querySelector("[aria-label*='applied' i], [title*='applied' i], [class*='applied' i]");
    if (hasAppliedAttr) return true;

    // Check for Green Checkmark SVG or green badge safely
    const svgs = element.querySelectorAll("svg");
    for (const svg of svgs) {
      let color = "";
      let fill = svg.getAttribute("fill") || "";
      let stroke = svg.getAttribute("stroke") || "";

      if (element.ownerDocument === document && typeof window.getComputedStyle === "function") {
        try {
          const cs = window.getComputedStyle(svg);
          color = cs.color || "";
          fill = fill || cs.fill || "";
          stroke = stroke || cs.stroke || "";
        } catch (e) {}
      }

      const isGreen =
        color.includes("16, 185, 129") ||
        color.includes("0, 166, 81") ||
        color.includes("46, 125, 50") ||
        fill.includes("16, 185, 129") ||
        fill.includes("0, 166, 81") ||
        fill.includes("46, 125, 50") ||
        stroke.includes("16, 185, 129");

      if (isGreen) return true;
    }

    return false;
  }

  // Extract clean structured text lines even in unrendered DOMParser documents
  function getCardTextLines(cardEl) {
    if (!cardEl) return [];

    const clone = cardEl.cloneNode(true);

    // Remove buttons, tooltips, clipboard and share buttons from clone
    const junkEls = clone.querySelectorAll("button, svg, [role='tooltip'], [aria-hidden='true'], [class*='share'], [class*='clipboard']");
    junkEls.forEach((j) => j.remove());

    // Insert newlines around block tags and breaks so text doesn't glue together
    const blockTags = clone.querySelectorAll("div, p, h1, h2, h3, h4, h5, h6, li, section, article, tr, br, hr");
    blockTags.forEach((b) => {
      if (b.tagName.toLowerCase() === "br") {
        b.replaceWith(document.createTextNode("\n"));
      } else {
        b.prepend(document.createTextNode("\n"));
        b.append(document.createTextNode("\n"));
      }
    });

    const text = clone.textContent || "";
    return text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && l.toUpperCase() !== "PRO");
  }

  // Extract Creative Fields from right details pane
  function getCreativeFieldsText() {
    let result = "";

    const allLabels = document.querySelectorAll("h2, h3, h4, span, div, p");
    for (const el of allLabels) {
      if (el.textContent && el.textContent.trim().toUpperCase() === "CREATIVE FIELDS") {
        const parent = el.parentElement;
        if (parent) {
          result += " " + parent.innerText;
        }
      }
    }

    const rightPane = document.querySelector('[class*="JobDetails"], [class*="job-details"], main > div:last-child');
    if (rightPane) {
      result += " " + rightPane.innerText;
    }

    return result.toLowerCase();
  }

  // Check if job matches user's keyword filter (Title & Creative Fields)
  function matchesKeywordFilter(job) {
    if (!settings.keywordFilter || !settings.keywordFilter.trim()) {
      return true;
    }

    const keywords = settings.keywordFilter
      .split(",")
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 2);

    if (keywords.length === 0) return true;

    // 1. Check Job Title
    const titleLower = (job.title || "").toLowerCase();
    for (const kw of keywords) {
      if (titleLower.includes(kw)) {
        console.log(`[Behance Alert Pro] Keyword match in Title: "${kw}" in "${job.title}"`);
        return true;
      }
    }

    // 2. Check Job Card text
    const cardTextLower = job.domElement ? (job.domElement.innerText || "").toLowerCase() : "";
    for (const kw of keywords) {
      if (cardTextLower.includes(kw)) {
        console.log(`[Behance Alert Pro] Keyword match in Card text: "${kw}" in "${job.title}"`);
        return true;
      }
    }

    // 3. Check Creative Fields
    const creativeFields = getCreativeFieldsText();
    for (const kw of keywords) {
      if (creativeFields.includes(kw)) {
        console.log(`[Behance Alert Pro] Keyword match in Creative Fields: "${kw}" for "${job.title}"`);
        return true;
      }
    }

    return false;
  }

  // Extract all job card boxes from rootDoc (live document or Turbo fetched document)
  function extractJobsFromDOM(rootDoc = document) {
    const jobs = [];
    const seenTitles = new Set();

    const candidateBadges = rootDoc.querySelectorAll("span, a, p");

    for (const el of candidateBadges) {
      const t = el.textContent.trim();
      if (t !== "Freelance" && t !== "Full-Time") continue;

      let cardEl = el.parentElement;
      let depth = 0;
      let bestCard = null;

      while (cardEl && cardEl !== rootDoc.body && depth < 6) {
        const text = cardEl.textContent;
        const hasMoney = text.includes("US$") || text.includes("$") || text.toLowerCase().includes("under");
        const hasRemote = text.includes("•") || text.includes("Remote");

        if (hasMoney && hasRemote && text.length > 25 && text.length < 500) {
          bestCard = cardEl;
          break;
        }
        cardEl = cardEl.parentElement;
        depth++;
      }

      if (bestCard) {
        const parsed = parseJobCardFromElement(bestCard);
        if (parsed && parsed.title && !seenTitles.has(parsed.title)) {
          seenTitles.add(parsed.title);
          jobs.push(parsed);
        }
      }
    }

    // Fallback: check <a> links matching joblist pattern if badges didn't yield
    if (jobs.length === 0) {
      const jobAnchors = rootDoc.querySelectorAll("a[href*='/joblist/'], a[href*='/job/']");
      for (const anchor of jobAnchors) {
        const text = (anchor.textContent || "").trim();
        if (text.length > 10 && !seenTitles.has(text)) {
          const parsed = parseJobCardFromElement(anchor);
          if (parsed && parsed.title && !seenTitles.has(parsed.title)) {
            seenTitles.add(parsed.title);
            jobs.push(parsed);
          }
        }
      }
    }

    return jobs;
  }

  function parseJobCardFromElement(cardEl) {
    if (!cardEl) return null;

    const isApplied = checkIfApplied(cardEl);

    // 1. Look for explicit heading element for title
    let title = "";
    const heading = cardEl.querySelector("h2, h3, h4, [class*='Title'], [class*='title'], [class*='jobTitle']");
    if (heading) {
      const hText = heading.textContent.trim();
      if (hText.length >= 3 && !hText.toLowerCase().startsWith("applied")) {
        title = hText;
      }
    }

    const lines = getCardTextLines(cardEl);
    if (!title && lines.length > 0) {
      let idx = 0;
      while (
        idx < lines.length &&
        (lines[idx].toUpperCase() === "PRO" ||
         lines[idx].length <= 2 ||
         lines[idx].toLowerCase().startsWith("applied"))
      ) {
        idx++;
      }
      title = lines[idx] || lines[0] || "";
    }

    if (!title) return null;

    // Clean up title from common trailing artifacts
    title = title
      .replace(/\s+/g, " ")
      .replace(/(?:Clipboard|Copy link|Share).*$/i, "")
      .trim();

    let client = "";
    let location = "Remote";
    let budget = "";
    let postedTime = "";

    lines.forEach((line) => {
      if (line === title || title.includes(line)) return;

      if (line.includes("•")) {
        const parts = line.split("•").map((p) => p.trim());
        if (!client && parts[0] && !parts[0].toLowerCase().includes("applied")) {
          client = parts[0];
        }
        if (parts[1]) {
          location = parts[1];
        }
      } else if (line.toLowerCase().includes("remote") && (!client || client === "Remote")) {
        location = line;
      }

      if (line.includes("US$") || line.includes("$") || line.toLowerCase().includes("under")) {
        budget = line;
      }

      if (
        line.includes("ago") ||
        line.includes("yesterday") ||
        line.includes("today") ||
        line.includes("Ends in") ||
        line.toLowerCase().startsWith("applied")
      ) {
        postedTime = line;
      }
    });

    // Extract actual link if present
    let jobLink = window.location.href;
    const anchor = cardEl.tagName === "A" ? cardEl : cardEl.querySelector("a[href*='/joblist/'], a[href*='/job/'], a");
    if (anchor && anchor.getAttribute("href")) {
      const rawHref = anchor.getAttribute("href");
      jobLink = rawHref.startsWith("http") ? rawHref : `https://www.behance.net${rawHref}`;
    }

    const id = generateJobId(title, client, jobLink);

    return {
      id: id,
      title: title,
      client: client,
      location: location,
      budget: budget || "Freelance",
      postedTime: postedTime || "Recently posted",
      isApplied: isApplied,
      link: jobLink,
      domElement: cardEl
    };
  }

  // ==========================================
  // DISCOVERED JOBS HANDLER (COMMON FOR DOM & TURBO)
  // ==========================================
  function processDiscoveredJobs(allJobs, isTurbo = false) {
    if (!allJobs || allJobs.length === 0) return;

    const topJob = allJobs[0];
    updateStatusPill(allJobs.length, topJob ? topJob.title : "", isTurbo);

    // BASELINE ESTABLISHMENT:
    // When the tab opens or monitoring activates, mark ALL currently visible jobs as baseline.
    // NEVER trigger alerts for pre-existing jobs on the page!
    if (!isSessionBaselineReady) {
      console.log(`[Behance Alert Pro] 🛡️ Establishing Session Baseline with ${allJobs.length} existing jobs.`);
      allJobs.forEach((j) => {
        knownJobIds.add(j.id);
        alreadyAlertedIds.add(j.id);
      });
      isSessionBaselineReady = true;
      chrome.storage.local.set({
        knownJobIds: Array.from(knownJobIds).slice(0, 500)
      });
      return;
    }

    // Inspect the TOP 4 BOXES on the feed for genuine new arrivals
    const topBoxesToInspect = allJobs.slice(0, 4);

    for (let i = 0; i < topBoxesToInspect.length; i++) {
      const job = topBoxesToInspect[i];

      // 1. Ignore if user already applied to this job
      if (settings.ignoreApplied && job.isApplied) {
        knownJobIds.add(job.id);
        alreadyAlertedIds.add(job.id);
        continue;
      }

      // 2. Ignore old jobs (e.g., posted 4 hours ago, 2 days ago, etc.)
      if (isOldJob(job)) {
        knownJobIds.add(job.id);
        alreadyAlertedIds.add(job.id);
        continue;
      }

      // 3. Deduplication: Has this job already been alerted or known?
      if (knownJobIds.has(job.id) || alreadyAlertedIds.has(job.id)) {
        continue;
      }

      // 4. THIS IS A GENUINE BRAND NEW JOB!
      // Add immediately to sets before async operations to prevent duplicate alerts
      knownJobIds.add(job.id);
      alreadyAlertedIds.add(job.id);
      chrome.storage.local.set({ knownJobIds: Array.from(knownJobIds).slice(0, 500) });

      // 5. Keyword filter check (Title, Card, Creative Fields)
      if (matchesKeywordFilter(job)) {
        const originLabel = isTurbo ? "⚡ TURBO SILENT SCAN" : "LIVE FEED SCAN";
        console.log(`%c[Behance Alert Pro] 🔔 NEW JOB VIA ${originLabel} IN BOX #${i + 1}: ${job.title}`, "color: #0057ff; font-weight: bold; font-size: 14px;");

        // 1. Play loud notification sound immediately
        if (settings.soundEnabled) {
          playNotificationChime();
        }

        // 2. Display in-browser floating popup card
        if (settings.inBrowserPopup) {
          displayInBrowserPopup(job);
        } else {
          flashTabTitle(job.title);
        }

        // Notify background worker safely
        try {
          chrome.runtime.sendMessage({
            action: "NEW_JOB_FOUND",
            job: {
              id: job.id,
              title: job.title,
              client: job.client,
              location: job.location,
              budget: job.budget,
              postedTime: job.postedTime,
              link: job.link
            }
          }, () => {
            if (chrome.runtime.lastError) {}
          });
        } catch {}
      } else {
        console.log(`[Behance Alert Pro] New job found but filtered by keyword: "${job.title}"`);
      }
    }
  }

  // ==========================================
  // SCAN FUNCTION WITH TOP-4 BOXES LOGIC
  // ==========================================
  function scanForJobs() {
    if (!isTargetTab || settings.isMonitoringActive === false) return;
    if (isScanRunning) return;
    isScanRunning = true;

    try {
      const allJobs = extractJobsFromDOM(document);
      processDiscoveredJobs(allJobs, false);
    } catch (e) {
      console.warn("[Behance Alert Pro] Scan error:", e);
    } finally {
      isScanRunning = false;
    }
  }
})();
