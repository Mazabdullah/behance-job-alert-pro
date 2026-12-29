// Background Service Worker for Behance Job Alert Pro v1.4.0

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['settings', 'knownJobIds', 'recentJobs'], (result) => {
    const currentSettings = result.settings || {};
    const defaultSettings = {
      isMonitoringActive: true,
      turboMode: true,
      turboInterval: 2, // seconds: Ultra-fast 2s silent background check (Hyper-Turbo)
      soundEnabled: true,
      volume: 0.85,
      inBrowserPopup: true,
      ignoreApplied: true,
      autoRefresh: false, // off by default since Turbo silent check is 10x faster and zero-flicker
      refreshInterval: 60, // seconds
      keywordFilter: "",
      lockToSpecificTab: true,
      targetTabId: null,
      targetTabTitle: ""
    };

    chrome.storage.local.set({
      settings: { ...defaultSettings, ...currentSettings },
      knownJobIds: result.knownJobIds || [],
      recentJobs: result.recentJobs || []
    });
  });

  // Setup periodic check alarm (every 1 minute as fallback)
// Setup periodic check alarm (every 1 minute as fallback)
  chrome.alarms.create("behanceJobCheckAlarm", {
    periodInMinutes: 1
  });
});

// Periodic alarm handler: triggers scan ONLY on the selected target tab
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "behanceJobCheckAlarm") {
    chrome.storage.local.get(["settings"], (data) => {
      const settings = data.settings || {};
      if (settings.isMonitoringActive === false || !settings.targetTabId) return;

      safeSendMessage(settings.targetTabId, { action: "SCAN_FOR_JOBS" }, (res) => {
        if (!res) {
          // Tab might be closed or unreachable; verify tab existence
          chrome.tabs.query({}, (tabs) => {
            const exists = (tabs || []).some((t) => t.id === settings.targetTabId);
            if (!exists) {
              settings.targetTabId = null;
              settings.targetTabTitle = "";
              chrome.storage.local.set({ settings });
            }
          });
        }
      });
    });
  }
});

// Clean up target tab if closed by user
chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.local.get(["settings"], (data) => {
    const settings = data.settings || {};
    if (settings.targetTabId === tabId) {
      settings.targetTabId = null;
      settings.targetTabTitle = "";
      chrome.storage.local.set({ settings });
    }
  });
});

// Safe sendMessage helper that checks runtime.lastError
function safeSendMessage(tabId, message, callback) {
  try {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        if (callback) callback(null);
        return;
      }
      if (callback) callback(response || { status: "ok" });
    });
  } catch {
    if (callback) callback(null);
  }
}

// Reliable Offscreen Audio Playback (Manifest V3)
let isCreatingOffscreen = false;
async function playAlertToneViaOffscreen(volume, tone) {
  try {
    if (chrome.offscreen) {
      const hasDoc = await chrome.offscreen.hasDocument();
      if (!hasDoc) {
        if (isCreatingOffscreen) {
          await new Promise((r) => setTimeout(r, 200));
        } else {
          isCreatingOffscreen = true;
          try {
            await chrome.offscreen.createDocument({
              url: 'offscreen.html',
              reasons: ['AUDIO_PLAYBACK'],
              justification: 'Notification chime playback for new job alerts'
            });
          } finally {
            isCreatingOffscreen = false;
          }
        }
      }
      chrome.runtime.sendMessage({
        action: "PLAY_OFFSCREEN_AUDIO",
        volume: volume,
        tone: tone
      }, () => {
        if (chrome.runtime.lastError) {}
      });
    }
  } catch (err) {
    console.warn("[Background] Offscreen audio error:", err);
  }
}

// Message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) return false;

  // 0. Direct audio playback request
  if (message.action === "PLAY_ALERT_SOUND") {
    chrome.storage.local.get(["settings"], (data) => {
      const settings = data.settings || {};
      const vol = typeof message.volume === "number" ? message.volume : (settings.volume || 0.85);
      const tone = message.tone || settings.soundTone || "crystal";
      playAlertToneViaOffscreen(vol, tone);
      sendResponse({ status: "sound_dispatched" });
    });
    return true; // async
  }

  // 1. Get info for content script on load
  if (message.action === "GET_CURRENT_TAB_INFO") {
    const currentTabId = sender.tab ? sender.tab.id : null;
    chrome.storage.local.get(["settings"], (data) => {
      const settings = data.settings || {};
      
      // Auto-lock if no target tab is set and this is a Behance joblist tab
      if (!settings.targetTabId && currentTabId && sender.tab.url && sender.tab.url.includes("behance.net/joblist")) {
        settings.targetTabId = currentTabId;
        settings.targetTabTitle = sender.tab.title || "Behance Jobs";
        chrome.storage.local.set({ settings });
      }

      const isTarget = currentTabId !== null && currentTabId === settings.targetTabId;
      sendResponse({
        tabId: currentTabId,
        isTarget: isTarget,
        targetTabId: settings.targetTabId,
        settings: settings
      });
    });
    return true; // async
  }

  // 2. Query open Behance tabs for popup UI
  if (message.action === "GET_BEHANCE_TABS") {
    chrome.tabs.query({ url: "*://*.behance.net/*" }, (tabs) => {
      chrome.storage.local.get(["settings"], (data) => {
        const settings = data.settings || {};
        const tabList = (tabs || []).map((t) => ({
          id: t.id,
          title: t.title || "Behance",
          url: t.url || "",
          active: t.active,
          favIconUrl: t.favIconUrl || ""
        }));
        sendResponse({
          tabs: tabList,
          targetTabId: settings.targetTabId
        });
      });
    });
    return true; // async
  }

  // 3. Set the target tab (Single Tab Lock)
  if (message.action === "SET_TARGET_TAB") {
    chrome.storage.local.get(["settings"], (data) => {
      const settings = data.settings || {};
      settings.targetTabId = message.tabId;
      settings.targetTabTitle = message.tabTitle || "Behance Jobs";
      settings.lockToSpecificTab = true;

      chrome.storage.local.set({ settings }, () => {
        chrome.tabs.query({ url: "*://*.behance.net/*" }, (tabs) => {
          (tabs || []).forEach((tab) => {
            safeSendMessage(tab.id, {
              action: "TARGET_TAB_CHANGED",
              targetTabId: message.tabId
            });
          });
        });
        sendResponse({ status: "success", targetTabId: message.tabId });
      });
    });
    return true; // async
  }

  // 3b. Broadcast settings update to open Behance tabs
  if (message.action === "UPDATE_SETTINGS") {
    chrome.tabs.query({ url: "*://*.behance.net/*" }, (tabs) => {
      (tabs || []).forEach((tab) => {
        safeSendMessage(tab.id, {
          action: "UPDATE_SETTINGS",
          settings: message.settings
        });
      });
    });
    sendResponse({ status: "broadcasted" });
    return false; // sync
  }

  // 4. Force immediate scan on the selected tab
  if (message.action === "SCAN_SELECTED_TAB") {
    chrome.storage.local.get(["settings"], (data) => {
      const settings = data.settings || {};
      const targetId = settings.targetTabId;
      if (targetId) {
        safeSendMessage(targetId, { action: "SCAN_FOR_JOBS" }, (res) => {
          sendResponse({ status: res ? "scanned" : "error", detail: res });
        });
      } else {
        sendResponse({ status: "no_target_tab" });
      }
    });
    return true; // async
  }

  // 5. New job detected from content script
  if (message.action === "NEW_JOB_FOUND") {
    const job = message.job;
    chrome.storage.local.get(["settings", "recentJobs", "knownJobIds"], (data) => {
      const settings = data.settings || {};
      let recent = data.recentJobs || [];
      let known = data.knownJobIds || [];

      if (!known.includes(job.id)) {
        known.unshift(job.id);
        if (known.length > 250) known.pop();

        recent.unshift(job);
        if (recent.length > 25) recent.pop();

        chrome.storage.local.set({ recentJobs: recent, knownJobIds: known });

        // Play loud sound via offscreen if sound enabled
        if (settings.soundEnabled !== false) {
          playAlertToneViaOffscreen(settings.volume, settings.soundTone);
        }

        try {
          chrome.action.setBadgeText({ text: "NEW" });
          chrome.action.setBadgeBackgroundColor({ color: "#0057ff" });
        } catch {}
      }
      sendResponse({ status: "recorded" });
    });
    return true; // async
  }

  // 6. Clear badge
  if (message.action === "CLEAR_BADGE") {
    try {
      chrome.action.setBadgeText({ text: "" });
    } catch {}
    sendResponse({ status: "cleared" });
    return false; // sync
  }

  // 7. Test notification
  if (message.action === "TRIGGER_TEST_NOTIFICATION") {
    chrome.storage.local.get(["settings"], (data) => {
      const settings = data.settings || {};
      const targetId = settings.targetTabId;

      if (settings.soundEnabled !== false) {
        playAlertToneViaOffscreen(settings.volume, settings.soundTone);
      }

      const testJob = {
        id: "test-" + Date.now(),
        title: "Motion Graphics & Brand Identity Video",
        client: "Apex Digital Agency",
        location: "Remote",
        budget: "US$ 500 - 1,000",
        postedTime: "Just now",
        link: "https://www.behance.net/joblist",
        matchedKeyword: settings.keywordFilter ? settings.keywordFilter.split(",")[0].trim() : "Motion Graphics",
        isTest: true
      };

      if (targetId) {
        safeSendMessage(targetId, {
          action: "DISPLAY_IN_BROWSER_POPUP",
          job: testJob
        });
      } else {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs && tabs[0]) {
            safeSendMessage(tabs[0].id, {
              action: "DISPLAY_IN_BROWSER_POPUP",
              job: testJob
            });
          }
        });
      }
      sendResponse({ status: "test_triggered" });
    });
    return true; // async
  }

  return false;
});
