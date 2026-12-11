chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error("Gagal set sidePanel behavior:", err));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "NAVIGATE_TO_FORM") {
    const targetUrl =
      message.url ||
      "https://srikandi.arsip.go.id/pembuatan-naskah-keluar/registrasi-naskah-keluar";

    const tabId = sender?.tab?.id;
    if (tabId) {
      chrome.tabs.update(tabId, { url: targetUrl }, () => {
        sendResponse({ ok: true });
      });
      return true;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) {
        chrome.tabs.update(tabs[0].id, { url: targetUrl }, () => {
          sendResponse({ ok: true });
        });
      } else {
        sendResponse({ ok: false });
      }
    });
    return true;
  }
});