const releasePage = "https://github.com/ScTigerFang/runescape-3-asset-studio/releases/tag/";
const checkInterval = 30 * 60 * 1000;

function versionParts(version) {
    if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
        throw new Error("Invalid Studio version");
    }
    return version.split(".").map(Number);
}

export function studioUpdate(current, latest) {
    const installed = versionParts(current.version);
    const available = versionParts(latest.version);
    for (let i = 0; i < installed.length; i++) {
        if (available[i] !== installed[i]) return available[i] > installed[i];
    }
    return current.edition === "web" && current.buildId !== latest.buildId;
}

function attachUpdateNotice() {
    const current = document.getElementById("studio-build").dataset;
    const windows = current.edition === "windows";
    const checkButton = document.getElementById("studio-update-check");
    const notice = document.getElementById("studio-update");
    const message = document.getElementById("studio-update-message");
    const download = document.getElementById("studio-update-download");
    const refresh = document.getElementById("studio-update-refresh");
    const dismiss = document.getElementById("studio-update-dismiss");
    const dismissedKey = "studio-dismissed-update:" + current.edition;
    let dismissed = "";
    try { dismissed = localStorage.getItem(dismissedKey) ?? ""; } catch { /* Storage can be disabled. */ }
    let displayedUpdate = "";
    let nextCheck = 0;

    function showNotice(text, version = "", key = "") {
        displayedUpdate = key;
        notice.hidden = false;
        notice.classList.toggle("has-update", Boolean(version));
        message.textContent = text;
        download.hidden = !version || !windows;
        refresh.hidden = !version || windows;
        if (version && windows) download.href = releasePage + "v" + version;
    }

    async function check(manual = false) {
        if (checkButton.disabled) return;
        checkButton.disabled = true;
        nextCheck = Date.now() + checkInterval;
        if (manual && !displayedUpdate) showNotice("Checking for updates…");
        try {
            const endpoint = windows ? "/api/studio-update" : "studio-version.json";
            const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(8000) });
            if (!response.ok) throw new Error("Update service unavailable");
            const latest = await response.json();
            if (!windows && !/^[0-9a-f]{8}$/.test(latest.buildId ?? "")) throw new Error("Invalid Web build ID");

            if (studioUpdate(current, latest)) {
                const key = windows ? latest.version : latest.version + "/" + latest.buildId;
                if (manual || key !== dismissed) {
                    const update = windows ? "Windows v" + latest.version : "Web v" + latest.version;
                    const text = latest.version === current.version ? "A newer Web build is available." : update + " is available.";
                    showNotice(text, latest.version, key);
                }
            } else if (manual) {
                showNotice("You’re up to date.");
            } else if (displayedUpdate) {
                notice.hidden = true;
                displayedUpdate = "";
            }
        } catch {
            if (manual && !displayedUpdate) showNotice("Couldn’t check for updates. Try again when you’re online.");
        } finally {
            checkButton.disabled = false;
        }
    }

    checkButton.hidden = false;
    checkButton.addEventListener("click", () => { void check(true); });
    dismiss.addEventListener("click", () => {
        if (displayedUpdate) {
            dismissed = displayedUpdate;
            try { localStorage.setItem(dismissedKey, dismissed); } catch { /* Dismiss for this session. */ }
        }
        displayedUpdate = "";
        notice.hidden = true;
        checkButton.focus();
    });
    refresh.addEventListener("click", () => location.reload());
    function checkWhenVisible() {
        if (!document.hidden && Date.now() >= nextCheck) void check();
    }
    document.addEventListener("visibilitychange", checkWhenVisible);
    setInterval(checkWhenVisible, checkInterval);
    void check();
}

if (typeof document !== "undefined") attachUpdateNotice();
