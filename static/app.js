(() => {
  const PRESETS = {
    precise: {
      temperature: 0.15,
      min_p: 0.05,
      top_p: 0.9,
      top_k: 40,
      repeat_penalty: 1.05,
      max_tokens: 256,
    },
    balanced: {
      temperature: 0.7,
      min_p: 0.05,
      top_p: 0.9,
      top_k: 40,
      repeat_penalty: 1.1,
      max_tokens: 256,
    },
    chaos: {
      temperature: 1.85,
      min_p: 0.0,
      top_p: 1.0,
      top_k: 100,
      repeat_penalty: 1.1,
      max_tokens: 256,
    },
    penalty: {
      temperature: 0.95,
      min_p: 0.0,
      top_p: 0.98,
      top_k: 80,
      repeat_penalty: 1.95,
      max_tokens: 256,
    },
  };

  const PERSONAS = {
    tutor:
      "You are a concise AI Software Engineer explaining technical concepts clearly in plain English.",
    comic:
      "You are a witty software comedian. Reply concisely with absurd tech analogies and dry humor.",
    critic:
      "You are an overly dramatic film critic. Describe everyday things as tragic cinematic masterpieces in 3 sentences.",
  };

  const state = {
    messages: [],
    lastPrompt: "",
    isStreaming: false,
    abortController: null,
    connected: false,
    modelName: null,
    demoMode: false,
  };

  const $ = (id) => document.getElementById(id);
  const sliderTemp = $("slider-temp");
  const sliderMinP = $("slider-min-p");
  const sliderTopP = $("slider-top-p");
  const sliderTopK = $("slider-top-k");
  const sliderPenalty = $("slider-penalty");
  const sliderMaxTokens = $("slider-max-tokens");

  const valTemp = $("val-temp");
  const valMinP = $("val-min-p");
  const valTopP = $("val-top-p");
  const valTopK = $("val-top-k");
  const valPenalty = $("val-penalty");
  const valMaxTokens = $("val-max-tokens");

  const hintTemp = $("hint-temp");
  const hintMinP = $("hint-min-p");
  const hintPenalty = $("hint-penalty");
  const liveSummary = $("live-param-summary");

  const systemPrompt = $("system-prompt");
  const toggleMemory = $("toggle-memory");
  const toggleDemo = $("toggle-demo");

  const statusChip = $("status-chip");
  const statusText = $("status-text");
  const connectionBanner = $("connection-banner");
  const btnEnableDemo = $("btn-enable-demo");

  const chatFeed = $("chat-feed");
  const chatInner = $("chat-inner");
  const emptyState = $("empty-state");
  const chatForm = $("chat-form");
  const promptInput = $("prompt-input");
  const btnSend = $("btn-send");
  const btnRerun = $("btn-rerun");
  const btnClear = $("btn-clear-chat");

  const controlsPanel = $("controls-panel");
  const drawerBackdrop = $("drawer-backdrop");
  const btnToggleDrawer = $("btn-toggle-drawer");
  const toastEl = $("toast");

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
  }

  function getParams() {
    return {
      temperature: parseFloat(sliderTemp.value),
      min_p: parseFloat(sliderMinP.value),
      top_p: parseFloat(sliderTopP.value),
      top_k: parseInt(sliderTopK.value, 10),
      repeat_penalty: parseFloat(sliderPenalty.value),
      max_tokens: parseInt(sliderMaxTokens.value, 10),
    };
  }

  function formatParamStamp(p) {
    return `T ${p.temperature.toFixed(2)} · MinP ${p.min_p.toFixed(2)} · P ${p.top_p.toFixed(2)} · K ${p.top_k} · Pen ${p.repeat_penalty.toFixed(2)}`;
  }

  function syncSliderDisplays() {
    const p = getParams();
    valTemp.textContent = p.temperature.toFixed(2);
    valMinP.textContent = p.min_p.toFixed(2);
    valTopP.textContent = p.top_p.toFixed(2);
    valTopK.textContent = String(p.top_k);
    valPenalty.textContent = p.repeat_penalty.toFixed(2);
    valMaxTokens.textContent = String(p.max_tokens);
    liveSummary.textContent = formatParamStamp(p);

    valTemp.classList.toggle("zone-extreme", p.temperature >= 1.45);
    if (p.temperature <= 0.25) {
      hintTemp.textContent = "Highly deterministic: ideal for facts, JSON, and code.";
    } else if (p.temperature <= 0.9) {
      hintTemp.textContent = "Balanced: coherent with natural variety.";
    } else if (p.temperature <= 1.4) {
      hintTemp.textContent = "Creative: surprising word choices and playful phrasing.";
    } else {
      hintTemp.textContent = "Chaos zone! With Min-P=0, low-probability tokens go wild.";
    }

    valMinP.classList.toggle("zone-extreme", p.min_p === 0);
    if (p.min_p === 0) {
      hintMinP.textContent = "Guardrail OFF (0.00): unlocks unfiltered tail tokens & real chaos.";
    } else if (p.min_p <= 0.1) {
      hintMinP.textContent = "Active guardrail: filters out low-probability wild tokens.";
    } else {
      hintMinP.textContent = "Strict filter: only high-confidence tokens survive.";
    }

    valPenalty.classList.toggle("zone-extreme", p.repeat_penalty >= 1.55);
    if (p.repeat_penalty <= 1.05) {
      hintPenalty.textContent = "Minimal penalty: model may repeat phrases if stuck.";
    } else if (p.repeat_penalty <= 1.25) {
      hintPenalty.textContent = "Mild: prevents loops without distorting grammar.";
    } else if (p.repeat_penalty <= 1.55) {
      hintPenalty.textContent = "Strong: actively steers away from previously used words.";
    } else {
      hintPenalty.textContent = "Extreme! Bans even common words, forcing bizarre synonyms.";
    }
  }

  function clearActivePresets() {
    document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
  }

  function applyPreset(name) {
    const cfg = PRESETS[name];
    if (!cfg) return;
    sliderTemp.value = cfg.temperature;
    sliderMinP.value = cfg.min_p;
    sliderTopP.value = cfg.top_p;
    sliderTopK.value = cfg.top_k;
    sliderPenalty.value = cfg.repeat_penalty;
    sliderMaxTokens.value = cfg.max_tokens;
    clearActivePresets();
    const btn = document.querySelector(`.preset-btn[data-preset="${name}"]`);
    if (btn) btn.classList.add("active");
    syncSliderDisplays();
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderMarkdownLite(text) {
    const escaped = escapeHtml(text);
    const codeBlocks = [];
    let processed = escaped.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`<pre><code>${code.trimEnd()}</code></pre>`);
      return `__CODE_BLOCK_${idx}__`;
    });

    processed = processed
      .replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");

    codeBlocks.forEach((html, idx) => {
      processed = processed.replace(`__CODE_BLOCK_${idx}__`, html);
    });
    return processed;
  }

  function scrollToBottom() {
    chatFeed.scrollTop = chatFeed.scrollHeight;
  }

  function appendUserMessage(text) {
    if (emptyState) emptyState.style.display = "none";
    const wrapper = document.createElement("article");
    wrapper.className = "msg msg-user";
    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.textContent = text;
    wrapper.appendChild(bubble);
    chatInner.appendChild(wrapper);
    scrollToBottom();
  }

  function createAssistantMessage(params) {
    if (emptyState) emptyState.style.display = "none";
    const wrapper = document.createElement("article");
    wrapper.className = "msg msg-assistant";

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";

    const roleRow = document.createElement("div");
    roleRow.className = "msg-role-row";

    const roleLabel = document.createElement("span");
    roleLabel.className = "msg-role";
    roleLabel.textContent = state.demoMode
      ? "Local Simulator"
      : state.modelName || "Local LLM";

    const stamp = document.createElement("span");
    stamp.className = "param-stamp";
    stamp.textContent = formatParamStamp(params);

    roleRow.appendChild(roleLabel);
    roleRow.appendChild(stamp);

    const body = document.createElement("div");
    body.className = "msg-body";
    body.innerHTML = '<span class="cursor-blink"></span>';

    const telemetry = document.createElement("div");
    telemetry.className = "telemetry-bar";
    telemetry.innerHTML = '<span class="telemetry-metric">Generating...</span>';

    bubble.appendChild(roleRow);
    bubble.appendChild(body);
    bubble.appendChild(telemetry);
    wrapper.appendChild(bubble);
    chatInner.appendChild(wrapper);
    scrollToBottom();

    return { body, telemetry };
  }

  function updateStatusUI() {
    statusChip.classList.remove("connected", "simulated");
    if (state.demoMode) {
      statusChip.classList.add("simulated");
      statusText.textContent = "Simulated Mode";
      connectionBanner.classList.remove("visible");
    } else if (state.connected) {
      statusChip.classList.add("connected");
      statusText.textContent = state.modelName || "llama-server";
      connectionBanner.classList.remove("visible");
    } else {
      statusText.textContent = "llama-server offline";
      connectionBanner.classList.add("visible");
    }
  }

  async function checkHealth(silent = false) {
    try {
      const resp = await fetch("/api/health");
      const data = await resp.json();
      state.connected = Boolean(data.connected);
      state.modelName = data.model_name;
      if (state.connected && state.demoMode) {
        state.demoMode = false;
        toggleDemo.checked = false;
      }
      updateStatusUI();
      if (!silent) {
        showToast(
          state.connected
            ? `Connected to ${state.modelName}`
            : "llama-server is not running on localhost:8080"
        );
      }
    } catch {
      state.connected = false;
      updateStatusUI();
    }
  }

  function setStreamingState(active) {
    state.isStreaming = active;
    btnSend.textContent = active ? "Stop" : "Send";
    btnSend.classList.toggle("stopping", active);
    btnRerun.disabled = active;
  }

  async function sendPrompt(rawText) {
    const text = rawText.trim();
    if (!text) return;

    if (!state.connected && !state.demoMode) {
      showToast("Start llama-server or enable 'Simulated Mode' to test.");
      return;
    }

    state.lastPrompt = text;
    btnRerun.classList.add("visible");

    const params = getParams();
    appendUserMessage(text);

    const historyToSend = toggleMemory.checked
      ? [...state.messages, { role: "user", content: text }]
      : [{ role: "user", content: text }];

    const { body, telemetry } = createAssistantMessage(params);

    const controller = new AbortController();
    state.abortController = controller;
    setStreamingState(true);

    let accumulated = "";
    let receivedMetrics = null;

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: historyToSend,
          system_prompt: systemPrompt.value,
          ...params,
          demo_mode: state.demoMode,
        }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const block of events) {
          const lines = block.split("\n");
          let eventName = "message";
          let dataLine = "";
          for (const line of lines) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine);

          if (eventName === "token") {
            accumulated += payload.content;
            body.innerHTML =
              renderMarkdownLite(accumulated) + '<span class="cursor-blink"></span>';
            scrollToBottom();
          } else if (eventName === "metrics") {
            receivedMetrics = payload;
          } else if (eventName === "error") {
            body.innerHTML = `<div class="msg-error">${escapeHtml(payload.message)}</div>`;
            telemetry.innerHTML = '<span class="telemetry-metric">Inference error</span>';
          }
        }
      }

      if (accumulated) {
        body.innerHTML = renderMarkdownLite(accumulated);
        if (toggleMemory.checked) {
          state.messages.push({ role: "user", content: text });
          state.messages.push({ role: "assistant", content: accumulated });
        }
      }

      if (receivedMetrics) {
        const simBadge = receivedMetrics.simulated
          ? '<span class="telemetry-badge-sim">· simulated</span>'
          : "";
        telemetry.innerHTML = `
          <span class="telemetry-metric">TTFT <strong>${receivedMetrics.ttft_ms} ms</strong></span>
          <span class="telemetry-metric">Speed <strong>${receivedMetrics.tokens_per_sec} tok/s</strong></span>
          <span class="telemetry-metric">Tokens <strong>${receivedMetrics.tokens}</strong></span>
          ${simBadge}
        `;
      }
    } catch (err) {
      if (err.name === "AbortError") {
        body.innerHTML = renderMarkdownLite(accumulated || "(Generation stopped)");
        telemetry.innerHTML = '<span class="telemetry-metric">Stopped by user</span>';
      } else {
        body.innerHTML = `<div class="msg-error">Connection error: ${escapeHtml(String(err.message || err))}</div>`;
        telemetry.innerHTML = '<span class="telemetry-metric">No metrics</span>';
      }
    } finally {
      state.abortController = null;
      setStreamingState(false);
      scrollToBottom();
    }
  }

  [sliderTemp, sliderMinP, sliderTopP, sliderTopK, sliderPenalty, sliderMaxTokens].forEach((el) => {
    el.addEventListener("input", () => {
      clearActivePresets();
      syncSliderDisplays();
    });
  });

  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyPreset(btn.dataset.preset);
    });
  });

  document.querySelectorAll(".chip-btn[data-persona]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = PERSONAS[btn.dataset.persona];
      if (p) {
        systemPrompt.value = p;
        showToast(`System prompt set to "${btn.textContent}"`);
      }
    });
  });

  document.querySelectorAll(".starter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      promptInput.value = btn.dataset.prompt || "";
      promptInput.focus();
      sendPrompt(promptInput.value);
      promptInput.value = "";
      autoResizeTextarea();
    });
  });

  document.querySelectorAll(".phase-tab[data-coming]").forEach((tab) => {
    tab.addEventListener("click", () => showToast(tab.dataset.coming));
  });

  toggleDemo.addEventListener("change", () => {
    state.demoMode = toggleDemo.checked;
    updateStatusUI();
  });

  btnEnableDemo.addEventListener("click", () => {
    state.demoMode = true;
    toggleDemo.checked = true;
    updateStatusUI();
    showToast("Simulated Mode enabled — try changing presets!");
  });

  statusChip.addEventListener("click", () => checkHealth(false));

  btnRerun.addEventListener("click", () => {
    if (!state.isStreaming && state.lastPrompt) {
      sendPrompt(state.lastPrompt);
    }
  });

  btnClear.addEventListener("click", () => {
    if (state.abortController) state.abortController.abort();
    state.messages = [];
    state.lastPrompt = "";
    btnRerun.classList.remove("visible");
    chatInner.querySelectorAll(".msg").forEach((el) => el.remove());
    if (emptyState) emptyState.style.display = "flex";
    showToast("Chat cleared");
  });

  function autoResizeTextarea() {
    promptInput.style.height = "auto";
    promptInput.style.height = Math.min(promptInput.scrollHeight, 150) + "px";
  }

  promptInput.addEventListener("input", autoResizeTextarea);
  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.isStreaming) {
      if (state.abortController) state.abortController.abort();
      return;
    }
    const text = promptInput.value;
    promptInput.value = "";
    autoResizeTextarea();
    sendPrompt(text);
  });

  function toggleDrawer(force) {
    const open = typeof force === "boolean" ? force : !controlsPanel.classList.contains("open");
    controlsPanel.classList.toggle("open", open);
    drawerBackdrop.classList.toggle("open", open);
  }

  btnToggleDrawer.addEventListener("click", () => toggleDrawer());
  drawerBackdrop.addEventListener("click", () => toggleDrawer(false));

  syncSliderDisplays();
  checkHealth(true);
})();
