// Behance Job Alert Pro v1.6.0 - Popup Controller with Segmented Tabs
// Real-time tab switching, single target tab locking, live radar status, Next-Gen Audio Studio & filters

document.addEventListener("DOMContentLoaded", () => {
  // Navigation Tabs Elements
  const navTabs = document.querySelectorAll(".nav-tab");
  const panelContents = document.querySelectorAll(".panel-content");

  // Header Elements
  const headerStatusPill = document.getElementById("headerStatusPill");
  const refreshTabsBtn = document.getElementById("refreshTabsBtn");
  const openBehanceBtn = document.getElementById("openBehanceBtn");

  // Panel 1: Monitor Elements
  const tabsRadioList = document.getElementById("tabsRadioList");
  const openTabsBadge = document.getElementById("openTabsBadge");
  const masterStatusCard = document.getElementById("masterStatusCard");
  const masterStatusText = document.getElementById("masterStatusText");
  const masterSubText = document.getElementById("masterSubText");
  const masterToggle = document.getElementById("masterToggle");
  const scanNowBtn = document.getElementById("scanNowBtn");
  const jobsList = document.getElementById("jobsList");
  const jobCount = document.getElementById("jobCount");

  // Panel 2: Filters Elements
  const toggleIgnoreApplied = document.getElementById("toggleIgnoreApplied");
  const keywordInput = document.getElementById("keywordInput");
  const clearKeywordsBtn = document.getElementById("clearKeywordsBtn");
  const kwChips = document.querySelectorAll(".kw-chip");
  const saveFiltersBtn = document.getElementById("saveFiltersBtn");

  // Panel 3: Settings Elements
  const toggleSound = document.getElementById("toggleSound");
  const soundStatusBadge = document.getElementById("soundStatusBadge");
  const eqVisualizer = document.getElementById("eqVisualizer");
  const toneChips = document.querySelectorAll(".tone-chip");
  const previewToneBtn = document.getElementById("previewToneBtn");
  const volumeSlider = document.getElementById("volumeSlider");
  const volumeValue = document.getElementById("volumeValue");
  const volQuickBtns = document.querySelectorAll(".vol-quick-btn");
  const togglePopup = document.getElementById("togglePopup");
  const toggleTurboMode = document.getElementById("toggleTurboMode");
  const turboIntervalSelect = document.getElementById("turboIntervalSelect");
  const turboRadarBadge = document.getElementById("turboRadarBadge");
  const toggleAutoRefresh = document.getElementById("toggleAutoRefresh");
  const refreshIntervalSelect = document.getElementById("refreshIntervalSelect");
  const testAlertBtn = document.getElementById("testAlertBtn");
  const saveSettingsBtn = document.getElementById("saveSettingsBtn");
  const clearHistoryBtn = document.getElementById("clearHistoryBtn");

  // Footer Elements
  const footerTabInfo = document.getElementById("footerTabInfo");

  let popupAudioCtx = null;
  let currentSettings = {};
  let selectedTone = "crystal";

  // Safe sendMessage helper
  function safeSendRuntimeMessage(msg, callback) {
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) {
          if (callback) callback(null);
          return;
        }
        if (callback) callback(res);
      });
    } catch {
      if (callback) callback(null);
    }
  }

  // Clear extension badge when popup is opened
  safeSendRuntimeMessage({ action: "CLEAR_BADGE" });

  // Open Behance header button
  if (openBehanceBtn) {
    openBehanceBtn.addEventListener("click", () => {
      chrome.tabs.create({ url: "https://www.behance.net/joblist" });
    });
  }

  // Refresh tabs button
  if (refreshTabsBtn) {
    refreshTabsBtn.addEventListener("click", () => {
      loadAndRenderBehanceTabs(currentSettings.targetTabId);
    });
  }

  // =========================================================================
  // 1. Navigation Tab Switching (Segmented Navigation)
  // =========================================================================
  navTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetPanelId = tab.getAttribute("data-panel");
      if (!targetPanelId) return;

      // Update active nav button
      navTabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");

      // Switch active panel
      panelContents.forEach((panel) => {
        if (panel.id === targetPanelId) {
          panel.classList.add("active");
        } else {
          panel.classList.remove("active");
        }
      });
    });
  });

  // =========================================================================
  // 2. Load Settings & Render UI State
  // =========================================================================
  chrome.storage.local.get(["settings", "recentJobs"], (result) => {
    const defaultSettings = {
      isMonitoringActive: true,
      turboMode: true,
      turboInterval: 2,
      soundEnabled: true,
      soundTone: "crystal",
      volume: 0.85,
      inBrowserPopup: true,
      ignoreApplied: true,
      autoRefresh: false,
      refreshInterval: 60,
      keywordFilter: "",
      lockToSpecificTab: true,
      targetTabId: null,
      targetTabTitle: ""
    };
    const settings = { ...defaultSettings, ...(result.settings || {}) };
    currentSettings = settings;
    selectedTone = settings.soundTone || "crystal";

    // Apply values to UI
    masterToggle.checked = settings.isMonitoringActive !== false;

    if (toggleTurboMode) {
      toggleTurboMode.checked = settings.turboMode !== false;
    }
    if (turboIntervalSelect) {
      turboIntervalSelect.value = String(settings.turboInterval || 2);
      if (!turboIntervalSelect.value) {
        turboIntervalSelect.value = "2";
      }
    }

    updateMasterUI(masterToggle.checked);

    toggleIgnoreApplied.checked = settings.ignoreApplied !== false;
    keywordInput.value = settings.keywordFilter || "";

    toggleSound.checked = settings.soundEnabled !== false;
    updateSoundBadge(toggleSound.checked);

    const initialVol = typeof settings.volume === "number" ? settings.volume : 0.85;
    volumeSlider.value = initialVol;
    volumeValue.innerText = `${Math.round(initialVol * 100)}%`;
    highlightQuickVolBtn(initialVol);

    // Apply selected tone chip
    toneChips.forEach((chip) => {
      if (chip.getAttribute("data-tone") === selectedTone) {
        chip.classList.add("active");
      } else {
        chip.classList.remove("active");
      }
    });

    togglePopup.checked = settings.inBrowserPopup !== false;
    toggleAutoRefresh.checked = settings.autoRefresh === true;

    if (settings.refreshInterval && refreshIntervalSelect) {
      refreshIntervalSelect.value = String(settings.refreshInterval);
    }

    // Render Recent Jobs
    renderRecentJobs(result.recentJobs || []);

    // Query and list open Behance tabs
    loadAndRenderBehanceTabs(settings.targetTabId);
  });

  // =========================================================================
  // 3. Tab Discovery & Radio Selection Management
  // =========================================================================
  function loadAndRenderBehanceTabs(savedTargetId) {
    if (refreshTabsBtn) refreshTabsBtn.classList.add("spinning");

    chrome.tabs.query({ url: "*://*.behance.net/*" }, (tabs) => {
      if (refreshTabsBtn) {
        setTimeout(() => refreshTabsBtn.classList.remove("spinning"), 400);
      }

      const tabsFound = tabs || [];
      openTabsBadge.innerText = `${tabsFound.length} Tabs`;

      if (tabsFound.length === 0) {
        tabsRadioList.innerHTML = `
          <div class="tab-empty-state">
            <p style="margin-bottom: 6px;">No Behance tabs open right now.</p>
            <button id="openNewJoblistTabBtn" class="btn btn-secondary" style="padding: 4px 10px; font-size: 11px;">
              + Open Behance Joblist Tab
            </button>
          </div>
        `;
        const openBtn = document.getElementById("openNewJoblistTabBtn");
        if (openBtn) {
          openBtn.addEventListener("click", () => {
            chrome.tabs.create({ url: "https://www.behance.net/joblist" }, (newTab) => {
              if (newTab) {
                currentSettings.targetTabId = newTab.id;
                currentSettings.targetTabTitle = "Behance Jobs";
                safeSendRuntimeMessage({
                  action: "SET_TARGET_TAB",
                  tabId: newTab.id,
                  tabTitle: "Behance Jobs"
                });
                updateFooterTabInfo("Behance Jobs");
              }
            });
          });
        }
        updateFooterTabInfo("No Tab Selected");
        return;
      }

      // Check if savedTargetId still exists in open tabs
      let targetFound = tabsFound.find((t) => t.id === savedTargetId);
      if (!targetFound) {
        // Auto-select first joblist tab or first Behance tab
        targetFound = tabsFound.find((t) => t.url && t.url.includes("joblist")) || tabsFound[0];
        if (targetFound) {
          currentSettings.targetTabId = targetFound.id;
          currentSettings.targetTabTitle = targetFound.title || "Behance";
          safeSendRuntimeMessage({
            action: "SET_TARGET_TAB",
            tabId: targetFound.id,
            tabTitle: targetFound.title || "Behance"
          });
        }
      }

      const activeTabId = targetFound ? targetFound.id : null;
      if (targetFound) {
        updateFooterTabInfo(targetFound.title || "Behance Jobs");
      }

      tabsRadioList.innerHTML = tabsFound
        .map((tab) => {
          const isSelected = tab.id === activeTabId;
          const displayTitle = escapeHtml(tab.title || "Behance");
          const isJoblist = tab.url && tab.url.includes("/joblist");
          return `
            <div class="tab-radio-card ${isSelected ? "selected" : ""}" data-tab-id="${tab.id}" data-tab-title="${escapeHtml(tab.title || "Behance")}">
              <div class="tab-radio-left">
                <span class="custom-radio"></span>
                <div class="tab-info-text">
                  <div class="tab-title-text" title="${displayTitle}">${displayTitle}</div>
                  <div class="tab-url-text">${isJoblist ? "🎯 /joblist (Recommended)" : escapeHtml(tab.url || "")}</div>
                </div>
              </div>
              <div class="tab-radio-right">
                ${isSelected ? '<span class="badge-active">TARGET</span>' : ""}
                <button type="button" class="btn-view-tab" data-tab-id="${tab.id}" title="Switch to this tab">View</button>
              </div>
            </div>
          `;
        })
        .join("");

      // Add Click Listener to Radio Cards
      const radioCards = tabsRadioList.querySelectorAll(".tab-radio-card");
      radioCards.forEach((card) => {
        card.addEventListener("click", (e) => {
          if (e.target.classList.contains("btn-view-tab")) {
            const tabId = parseInt(e.target.getAttribute("data-tab-id"), 10);
            if (tabId) {
              chrome.tabs.update(tabId, { active: true });
            }
            return;
          }

          const tabId = parseInt(card.getAttribute("data-tab-id"), 10);
          const tabTitle = card.getAttribute("data-tab-title") || "Behance Jobs";

          radioCards.forEach((c) => c.classList.remove("selected"));
          card.classList.add("selected");

          currentSettings.targetTabId = tabId;
          currentSettings.targetTabTitle = tabTitle;

          safeSendRuntimeMessage({
            action: "SET_TARGET_TAB",
            tabId: tabId,
            tabTitle: tabTitle
          });

          updateFooterTabInfo(tabTitle);
          loadAndRenderBehanceTabs(tabId);
        });
      });
    });
  }

  function updateFooterTabInfo(title) {
    if (footerTabInfo) {
      const short = title.length > 24 ? title.slice(0, 24) + "..." : title;
      footerTabInfo.innerText = `Locked: ${short}`;
    }
  }

  // =========================================================================
  // 4. Master Monitoring Switch
  // =========================================================================
  masterToggle.addEventListener("change", () => {
    const isActive = masterToggle.checked;
    currentSettings.isMonitoringActive = isActive;
    updateMasterUI(isActive);

    chrome.storage.local.get(["settings"], (data) => {
      const s = data.settings || {};
      s.isMonitoringActive = isActive;
      chrome.storage.local.set({ settings: s }, () => {
        safeSendRuntimeMessage({ action: "UPDATE_SETTINGS", settings: s });
      });
    });
  });

  function updateMasterUI(isActive) {
    const isTurbo = currentSettings.turboMode !== false;
    const interval = currentSettings.turboInterval || 2;

    if (isActive) {
      masterStatusCard.classList.remove("paused");
      masterStatusText.innerText = "MONITORING ACTIVE";
      masterSubText.innerText = isTurbo
        ? `Hyper-Turbo: Scanning every ${interval}s with Live Cache-Buster`
        : "Standard scan active on target tab";

      headerStatusPill.classList.remove("paused");
      headerStatusPill.innerHTML = '<span class="status-dot"></span><span class="status-label">ACTIVE</span>';

      if (turboRadarBadge) {
        turboRadarBadge.style.display = isTurbo ? "inline-block" : "none";
        turboRadarBadge.innerText = `⚡ HYPER ${interval}s`;
      }
    } else {
      masterStatusCard.classList.add("paused");
      masterStatusText.innerText = "MONITORING PAUSED";
      masterSubText.innerText = "Target tab is dormant. Flip switch to resume.";

      headerStatusPill.classList.add("paused");
      headerStatusPill.innerHTML = '<span class="status-dot"></span><span class="status-label">PAUSED</span>';
      if (turboRadarBadge) {
        turboRadarBadge.style.display = "none";
      }
    }
  }

  // =========================================================================
  // 5. Instant Manual Scan Button
  // =========================================================================
  if (scanNowBtn) {
    scanNowBtn.addEventListener("click", () => {
      const origHtml = scanNowBtn.innerHTML;
      scanNowBtn.innerHTML = `<span>Scanning...</span>`;
      scanNowBtn.disabled = true;

      const targetId = currentSettings.targetTabId;
      if (targetId) {
        safeSendRuntimeMessage({ action: "SCAN_SELECTED_TAB" }, (res) => {
          if (res && res.status === "scanned") {
            scanNowBtn.innerHTML = `<span>✓ Scanned!</span>`;
          } else {
            scanNowBtn.innerHTML = `<span>Tab Busy / Checked</span>`;
          }
          setTimeout(() => {
            scanNowBtn.innerHTML = origHtml;
            scanNowBtn.disabled = false;
          }, 1200);
        });
      } else {
        scanNowBtn.innerHTML = `<span>Select Tab First</span>`;
        setTimeout(() => {
          scanNowBtn.innerHTML = origHtml;
          scanNowBtn.disabled = false;
        }, 1400);
      }
    });
  }

  // =========================================================================
  // 6. Keywords & Filters (Panel 2)
  // =========================================================================
  if (clearKeywordsBtn) {
    clearKeywordsBtn.addEventListener("click", () => {
      keywordInput.value = "";
    });
  }

  kwChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const kw = chip.getAttribute("data-kw");
      if (!kw) return;
      const current = keywordInput.value.trim();
      if (!current) {
        keywordInput.value = kw;
      } else {
        const parts = current.split(",").map((s) => s.trim().toLowerCase());
        if (!parts.includes(kw.toLowerCase())) {
          keywordInput.value = current + ", " + kw;
        }
      }
    });
  });

  if (saveFiltersBtn) {
    saveFiltersBtn.addEventListener("click", () => {
      currentSettings.ignoreApplied = toggleIgnoreApplied.checked;
      currentSettings.keywordFilter = keywordInput.value.trim();
      saveCurrentSettings(saveFiltersBtn);
    });
  }

  // =========================================================================
  // 7. Next-Gen Sound Studio & Settings (Panel 3)
  // =========================================================================
  toggleSound.addEventListener("change", () => {
    updateSoundBadge(toggleSound.checked);
  });

  function updateSoundBadge(isOn) {
    if (!soundStatusBadge) return;
    if (isOn) {
      soundStatusBadge.innerText = "AUDIO ON";
      soundStatusBadge.classList.remove("muted");
    } else {
      soundStatusBadge.innerText = "MUTED";
      soundStatusBadge.classList.add("muted");
    }
  }

  // Tone Chip Selection
  toneChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      toneChips.forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      selectedTone = chip.getAttribute("data-tone") || "crystal";
      currentSettings.soundTone = selectedTone;

      // Play sample immediately
      const vol = parseFloat(volumeSlider.value) || 0.85;
      playPreviewChime(vol);
    });
  });

  // Volume Slider
  volumeSlider.addEventListener("input", () => {
    const val = parseFloat(volumeSlider.value);
    volumeValue.innerText = `${Math.round(val * 100)}%`;
    highlightQuickVolBtn(val);
  });

  volumeSlider.addEventListener("change", () => {
    if (toggleSound.checked) {
      playPreviewChime(parseFloat(volumeSlider.value));
    }
  });

  // Quick Volume Preset Buttons
  volQuickBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = parseFloat(btn.getAttribute("data-vol"));
      if (!isNaN(val)) {
        volumeSlider.value = val;
        volumeValue.innerText = `${Math.round(val * 100)}%`;
        highlightQuickVolBtn(val);
        if (toggleSound.checked) {
          playPreviewChime(val);
        }
      }
    });
  });

  function highlightQuickVolBtn(currentVal) {
    volQuickBtns.forEach((btn) => {
      const v = parseFloat(btn.getAttribute("data-vol"));
      if (Math.abs(v - currentVal) < 0.04) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    });
  }

  // Preview Tone Button inside Sound Box
  if (previewToneBtn) {
    previewToneBtn.addEventListener("click", () => {
      const vol = parseFloat(volumeSlider.value) || 0.85;
      playPreviewChime(vol);
    });
  }

  // Test Loud Alarm Button at Bottom
  testAlertBtn.addEventListener("click", () => {
    const vol = parseFloat(volumeSlider.value) || 0.85;
    playPreviewChime(vol);

    // Also trigger in-browser popup on target tab
    safeSendRuntimeMessage({ action: "TRIGGER_TEST_NOTIFICATION" });

    const orig = testAlertBtn.innerHTML;
    testAlertBtn.innerHTML = `<span>🔔 Playing Alert...</span>`;
    setTimeout(() => {
      testAlertBtn.innerHTML = orig;
    }, 1500);
  });

  // Save Settings Button
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener("click", () => {
      currentSettings.soundEnabled = toggleSound.checked;
      currentSettings.soundTone = selectedTone;
      currentSettings.volume = parseFloat(volumeSlider.value) || 0.85;
      currentSettings.inBrowserPopup = togglePopup.checked;
      if (toggleTurboMode) {
        currentSettings.turboMode = toggleTurboMode.checked;
      }
      if (turboIntervalSelect) {
        currentSettings.turboInterval = parseInt(turboIntervalSelect.value, 10) || 2;
      }
      currentSettings.autoRefresh = toggleAutoRefresh.checked;
      currentSettings.refreshInterval = parseInt(refreshIntervalSelect.value, 10) || 60;
      updateMasterUI(masterToggle.checked);
      saveCurrentSettings(saveSettingsBtn);
    });
  }

  // Clear History / Reset Baseline
  if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener("click", () => {
      chrome.storage.local.set({ recentJobs: [], knownJobIds: [] }, () => {
        renderRecentJobs([]);
        const orig = clearHistoryBtn.innerText;
        clearHistoryBtn.innerText = "✓ Baseline Reset & History Cleared!";
        clearHistoryBtn.style.color = "#10b981";
        setTimeout(() => {
          clearHistoryBtn.innerText = orig;
          clearHistoryBtn.style.color = "";
        }, 1600);
      });
    });
  }

  // Helper: Save settings and provide button feedback
  function saveCurrentSettings(feedbackBtn = null) {
    currentSettings.isMonitoringActive = masterToggle.checked;
    currentSettings.ignoreApplied = toggleIgnoreApplied.checked;
    currentSettings.keywordFilter = keywordInput.value.trim();
    currentSettings.soundEnabled = toggleSound.checked;
    currentSettings.soundTone = selectedTone;
    currentSettings.volume = parseFloat(volumeSlider.value) || 0.85;
    currentSettings.inBrowserPopup = togglePopup.checked;
    if (toggleTurboMode) {
      currentSettings.turboMode = toggleTurboMode.checked;
    }
    if (turboIntervalSelect) {
      currentSettings.turboInterval = parseInt(turboIntervalSelect.value, 10) || 2;
    }
    currentSettings.autoRefresh = toggleAutoRefresh.checked;
    currentSettings.refreshInterval = parseInt(refreshIntervalSelect.value, 10) || 60;

    chrome.storage.local.get(["settings"], (data) => {
      const merged = { ...(data.settings || {}), ...currentSettings };
      chrome.storage.local.set({ settings: merged }, () => {
        safeSendRuntimeMessage({ action: "UPDATE_SETTINGS", settings: merged });

        if (feedbackBtn) {
          const origText = feedbackBtn.innerText;
          feedbackBtn.innerText = "✓ Settings Saved!";
          feedbackBtn.style.background = "#10b981";
          setTimeout(() => {
            feedbackBtn.innerText = origText;
            feedbackBtn.style.background = "";
          }, 1200);
        }
      });
    });
  }

  // Equalizer visualizer animation trigger
  function triggerEqAnimation(durationMs = 600) {
    if (!eqVisualizer) return;
    eqVisualizer.classList.add("playing");
    setTimeout(() => {
      if (eqVisualizer) eqVisualizer.classList.remove("playing");
    }, durationMs);
  }

  // Audio Playback Engine
  function playPreviewChime(vol) {
    triggerEqAnimation(700);

    const safeVol = Math.min(Math.max(vol, 0.05), 1.0);

    if (selectedTone === "crystal") {
      try {
        if (typeof LOUD_CHIME_URI !== "undefined" && LOUD_CHIME_URI) {
          const audio = new Audio(LOUD_CHIME_URI);
          audio.volume = safeVol;
          audio.play().catch(() => playSyntheticChime(safeVol, "crystal"));
        } else {
          playSyntheticChime(safeVol, "crystal");
        }
      } catch {
        playSyntheticChime(safeVol, "crystal");
      }
    } else {
      playSyntheticChime(safeVol, selectedTone);
    }
  }

  function playSyntheticChime(vol, tone = "crystal") {
    try {
      if (!popupAudioCtx) {
        popupAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (popupAudioCtx.state === "suspended") {
        popupAudioCtx.resume();
      }

      const now = popupAudioCtx.currentTime;

      if (tone === "paun") {
        // Iconic 4-Pulse Loud Klaxon / Car Horn: "PAUN! PAUN! PAUN! PAUN!"
        const hornFilter = popupAudioCtx.createBiquadFilter();
        hornFilter.type = "lowpass";
        hornFilter.frequency.setValueAtTime(2200, now);
        hornFilter.connect(popupAudioCtx.destination);

        [0, 0.15, 0.30, 0.45].forEach((offset) => {
          const osc1 = popupAudioCtx.createOscillator();
          const osc2 = popupAudioCtx.createOscillator();
          const gain = popupAudioCtx.createGain();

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
        // Modern synth cyber pulse
        const osc1 = popupAudioCtx.createOscillator();
        const osc2 = popupAudioCtx.createOscillator();
        const gain = popupAudioCtx.createGain();

        osc1.type = "sawtooth";
        osc1.frequency.setValueAtTime(523.25, now); // C5
        osc1.frequency.exponentialRampToValueAtTime(1046.5, now + 0.25);

        osc2.type = "sine";
        osc2.frequency.setValueAtTime(659.25, now); // E5
        osc2.frequency.exponentialRampToValueAtTime(1318.5, now + 0.3);

        gain.gain.setValueAtTime(vol * 0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(popupAudioCtx.destination);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.45);
        osc2.stop(now + 0.45);
      } else if (tone === "urgent") {
        // Urgent triple staccato chime
        [0, 0.1, 0.2].forEach((offset, idx) => {
          const osc = popupAudioCtx.createOscillator();
          const gain = popupAudioCtx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(987.77 + idx * 220, now + offset);
          gain.gain.setValueAtTime(vol * 0.7, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);

          osc.connect(gain);
          gain.connect(popupAudioCtx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.08);
        });
      } else if (tone === "radar") {
        // Deep sonar radar ping
        const osc = popupAudioCtx.createOscillator();
        const gain = popupAudioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(440, now); // A4
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.5);

        gain.gain.setValueAtTime(vol * 0.8, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

        osc.connect(gain);
        gain.connect(popupAudioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.65);
      } else {
        // Crystal Bell (high crisp double harmonic)
        const osc1 = popupAudioCtx.createOscillator();
        const osc2 = popupAudioCtx.createOscillator();
        const gain = popupAudioCtx.createGain();

        osc1.type = "sine";
        osc1.frequency.setValueAtTime(880, now);
        osc1.frequency.exponentialRampToValueAtTime(1760, now + 0.35);

        osc2.type = "triangle";
        osc2.frequency.setValueAtTime(1320, now + 0.05);

        gain.gain.setValueAtTime(vol * 0.7, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(popupAudioCtx.destination);

        osc1.start(now);
        osc2.start(now + 0.05);
        osc1.stop(now + 0.5);
        osc2.stop(now + 0.5);
      }
    } catch {}
  }

  // =========================================================================
  // 8. Render Recent Jobs Feed
  // =========================================================================
  function renderRecentJobs(jobs) {
    if (!jobs || jobs.length === 0) {
      jobCount.innerText = "0 Jobs";
      jobsList.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">💼</div>
          <p>No new jobs detected yet.</p>
          <small>Active on selected tab. New jobs appear here instantly.</small>
        </div>
      `;
      return;
    }

    jobCount.innerText = `${jobs.length} Jobs`;
    jobsList.innerHTML = jobs
      .map(
        (job) => `
        <a href="${escapeHtml(job.link || "https://www.behance.net/joblist")}" target="_blank" class="job-card">
          <div class="job-card-title">${escapeHtml(job.title)}</div>
          <div class="job-card-meta">
            <span>${escapeHtml(job.client || "Client")} • ${escapeHtml(job.location || "Remote")}</span>
            <span class="job-card-budget">${escapeHtml(job.budget || "Freelance")}</span>
          </div>
        </a>
      `
      )
      .join("");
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
});
