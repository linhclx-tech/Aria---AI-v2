
const $ = (id) => document.getElementById(id);

let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let isBusy = false;
let currentPage = "chat";

// =====================================
// 1. API CONNECTION
// =====================================

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && url !== "/api/login") {
      showLogin();
    }

    throw new Error(data.error || "Có lỗi xảy ra.");
  }

  return data;
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 3000);
}

function setBusy(value) {
  isBusy = value;
  $("sendBtn").disabled = value;
  $("micBtn").disabled = value;
  $("typingIndicator").classList.toggle("hidden", !value);
}

// =====================================
// 2. LOGIN
// =====================================

function showLogin() {
  $("loginScreen").classList.remove("hidden");
  $("appScreen").classList.add("hidden");
}

function showApp() {
  $("loginScreen").classList.add("hidden");
  $("appScreen").classList.remove("hidden");
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const password = $("passwordInput").value;
  $("loginError").textContent = "";

  try {
    await api("/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ password })
    });

    $("passwordInput").value = "";

    showApp();
    await initializeApp();

  } catch (error) {
    $("loginError").textContent = error.message;
  }
});

$("logoutBtn").addEventListener("click", async () => {
  try {
    await api("/api/logout", {
      method: "POST"
    });

    window.speechSynthesis?.cancel();
    showLogin();

  } catch (error) {
    showToast(error.message);
  }
});

// =====================================
// 3. INITIALIZATION
// =====================================

async function initializeApp() {
  try {
    const health = await api("/api/health");

    const ready =
      health.status === "ok" &&
      health.database &&
      health.openaiConfigured;

    $("connectionStatus").textContent = ready
      ? "Đã kết nối AI và cơ sở dữ liệu"
      : "Máy chủ cần hoàn tất cấu hình";

    if (!health.openaiConfigured) {
      showToast("Chưa cấu hình OpenAI API Key.");
    }

    if (!health.database) {
      showToast("Chưa kết nối PostgreSQL.");
    }

    await loadHistory();

  } catch (error) {
    $("connectionStatus").textContent = "Lỗi kết nối";
    showToast(error.message);
  }
}

async function checkLogin() {
  try {
    await api("/api/me");
    showApp();
    await initializeApp();
  } catch {
    showLogin();
  }
}

// =====================================
// 4. CHAT MESSAGE DISPLAY
// =====================================

function addMessage(role, content) {
  $("welcome").classList.add("hidden");

  const container = $("chatMessages");

  const message = document.createElement("div");
  message.className = `message ${role}`;

  if (role === "assistant") {
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    avatar.textContent = "🍒";
    message.appendChild(avatar);
  }

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";

  // textContent prevents HTML/script injection.
  bubble.textContent = content;

  message.appendChild(bubble);
  container.appendChild(message);

  container.scrollTop = container.scrollHeight;

  return bubble;
}

async function loadHistory() {
  try {
    const data = await api("/api/history");

    $("chatMessages").replaceChildren();

    if (!data.messages || data.messages.length === 0) {
      $("welcome").classList.remove("hidden");
      return;
    }

    $("welcome").classList.add("hidden");

    data.messages.forEach(message => {
      addMessage(message.role, message.content);
    });

  } catch (error) {
    showToast(error.message);
  }
}

// =====================================
// 5. SEND MESSAGE TO CHERRY
// =====================================

async function sendMessage(text) {
  const message = String(text || "").trim();

  if (!message || isBusy) return;

  $("messageInput").value = "";

  window.speechSynthesis?.cancel();

  addMessage("user", message);

  setBusy(true);

  try {
    const data = await api("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message
      })
    });

    addMessage("assistant", data.answer);

    speak(data.answer);

  } catch (error) {
    addMessage(
      "assistant",
      "Mình xin lỗi, hiện tại mình chưa thể trả lời. " +
      error.message
    );

  } finally {
    setBusy(false);
  }
}

$("sendBtn").addEventListener("click", () => {
  sendMessage($("messageInput").value);
});

$("messageInput").addEventListener("keydown", (event) => {
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing
  ) {
    event.preventDefault();
    sendMessage($("messageInput").value);
  }
});

// =====================================
// 6. CHERRY AI VOICE OUTPUT
// =====================================

function speak(text) {
  if (!("speechSynthesis" in window)) {
    return;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);

  const isEnglish =
    /^[A-Za-z0-9\s.,!?'"()-]+$/.test(text);

  utterance.lang = isEnglish ? "en-US" : "vi-VN";
  utterance.rate = 0.95;
  utterance.pitch = 1.05;
  utterance.volume = 1;

  const voices = window.speechSynthesis.getVoices();

  const preferredVoice = voices.find(voice => {
    return isEnglish
      ? voice.lang.toLowerCase().startsWith("en")
      : voice.lang.toLowerCase().startsWith("vi");
  });

  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }

  window.speechSynthesis.speak(utterance);
}

// =====================================
// 7. VOICE RECORDING
// =====================================

function getRecordingType() {
  if (!window.MediaRecorder) return "";

  const types = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus"
  ];

  return types.find(type =>
    MediaRecorder.isTypeSupported(type)
  ) || "";
}

function getFileExtension(type) {
  if (type.includes("mp4")) return "mp4";
  if (type.includes("ogg")) return "ogg";
  return "webm";
}

async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder) {
    showToast(
      "Trình duyệt không hỗ trợ ghi âm. Hãy dùng Chrome hoặc Safari mới."
    );
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    const mimeType = getRecordingType();

    mediaRecorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType } : undefined
    );

    audioChunks = [];

    mediaRecorder.ondataavailable = event => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };

    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());

      const actualType =
        mediaRecorder.mimeType || mimeType || "audio/webm";

      const audioBlob = new Blob(audioChunks, {
        type: actualType
      });

      if (audioBlob.size === 0) {
        showToast("Không thu được âm thanh.");
        return;
      }

      await transcribeAudio(audioBlob, actualType);
    };

    mediaRecorder.start();

    isRecording = true;

    $("micBtn").classList.add("recording");
    $("micBtn").textContent = "⏹";
    $("micBtn").title = "Nhấn để kết thúc ghi âm";

    showToast("Cherry đang lắng nghe bạn...");

  } catch (error) {
    showToast(
      "Không thể sử dụng micro. Hãy cấp quyền truy cập micro."
    );
  }
}

function stopRecording() {
  if (!mediaRecorder || !isRecording) return;

  isRecording = false;

  $("micBtn").classList.remove("recording");
  $("micBtn").textContent = "🎤";
  $("micBtn").title = "Ghi âm";

  mediaRecorder.stop();
  mediaRecorder = null;
}

$("micBtn").addEventListener("click", async () => {
  if (isBusy) return;

  if (isRecording) {
    stopRecording();
  } else {
    await startRecording();
  }
});

// =====================================
// 8. TRANSCRIBE AUDIO
// =====================================

async function transcribeAudio(blob, mimeType) {
  setBusy(true);

  try {
    const formData = new FormData();

    const extension = getFileExtension(mimeType);

    formData.append(
      "audio",
      blob,
      `cherry-recording.${extension}`
    );

    showToast("Cherry đang nghe và hiểu giọng nói...");

    const data = await api("/api/voice/transcribe", {
      method: "POST",
      body: formData
    });

    if (!data.text || !data.text.trim()) {
      throw new Error("Không nhận dạng được nội dung.");
    }

    setBusy(false);

    await sendMessage(data.text);

  } catch (error) {
    setBusy(false);
    showToast(error.message);
  }
}

// =====================================
// 9. MEMORY MANAGEMENT
// =====================================

async function loadMemories() {
  try {
    const data = await api("/api/memories");

    const container = $("memoryList");
    container.replaceChildren();

    if (!data.memories.length) {
      const empty = document.createElement("p");
      empty.textContent = "Cherry chưa có ký ức nào được lưu.";
      container.appendChild(empty);
      return;
    }

    data.memories.forEach(memory => {
      const item = document.createElement("div");
      item.className = "memory-item";

      const content = document.createElement("p");
      content.textContent = memory.content;

      const remove = document.createElement("button");
      remove.textContent = "Xóa";

      remove.addEventListener("click", async () => {
        if (!confirm("Bạn có chắc muốn xóa ký ức này?")) {
          return;
        }

        try {
          await api(`/api/memories/${memory.id}`, {
            method: "DELETE"
          });

          await loadMemories();
          showToast("Đã xóa ký ức.");

        } catch (error) {
          showToast(error.message);
        }
      });

      item.append(content, remove);
      container.appendChild(item);
    });

  } catch (error) {
    showToast(error.message);
  }
}

$("memoryForm").addEventListener("submit", async event => {
  event.preventDefault();

  const content = $("memoryInput").value.trim();

  if (!content) return;

  try {
    await api("/api/memories", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ content })
    });

    $("memoryInput").value = "";

    await loadMemories();

    showToast("Cherry đã lưu ký ức mới!");

  } catch (error) {
    showToast(error.message);
  }
});

// =====================================
// 10. PAGE NAVIGATION
// =====================================

function openPage(page) {
  currentPage = page;

  $("chatPage").classList.toggle(
    "hidden",
    page !== "chat"
  );

  $("memoriesPage").classList.toggle(
    "hidden",
    page !== "memories"
  );

  $("pageTitle").textContent =
    page === "chat"
      ? "Trò chuyện với Cherry"
      : "Ký ức của Cherry";

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  if (page === "memories") {
    loadMemories();
  }

  $("sidebar").classList?.remove("open");
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    openPage(button.dataset.page);
  });
});

// =====================================
// 11. NEW CHAT
// =====================================

$("newChatBtn").addEventListener("click", async () => {
  if (!confirm(
    "Bạn muốn xóa lịch sử trò chuyện hiện tại và bắt đầu mới?"
  )) {
    return;
  }

  try {
    await api("/api/history", {
      method: "DELETE"
    });

    $("chatMessages").replaceChildren();
    $("welcome").classList.remove("hidden");

    window.speechSynthesis?.cancel();

    openPage("chat");

    showToast("Đã bắt đầu cuộc trò chuyện mới.");

  } catch (error) {
    showToast(error.message);
  }
});

// =====================================
// 12. MOBILE MENU
// =====================================

$("menuBtn").addEventListener("click", () => {
  document.querySelector(".sidebar").classList.toggle("open");
});

// =====================================
// 13. LANGUAGE DISPLAY
// =====================================

$("languageSelect").addEventListener("change", event => {
  const language = event.target.value;

  if (language === "en") {
    $("pageTitle").textContent =
      currentPage === "chat"
        ? "Chat with Cherry"
        : "Cherry's Memories";

    $("messageInput").placeholder =
      "Message Cherry...";
  } else {
    $("pageTitle").textContent =
      currentPage === "chat"
        ? "Trò chuyện với Cherry"
        : "Ký ức của Cherry";

    $("messageInput").placeholder =
      "Nhắn tin cho Cherry...";
  }
});

// =====================================
// 14. QUICK SUGGESTIONS
// =====================================

document.querySelectorAll("[data-prompt]").forEach(button => {
  button.addEventListener("click", () => {
    sendMessage(button.dataset.prompt);
  });
});

// =====================================
// 15. START
// =====================================

if ("speechSynthesis" in window) {
  window.speechSynthesis.getVoices();
}

checkLogin();
