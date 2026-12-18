/**
 * auth.js
 * Logika login/logout client-side berbasis data/user.json (SHA-256) + sessionStorage.
 * Mendukung akses lintas halaman (index.html & pages/*.html).
 *
 * CATATAN KEAMANAN:
 * Login client-side dengan file data/user.json ini bersifat UI lock pribadi saja
 * untuk mencegah akses tidak sengaja di browser, BUKAN proteksi keamanan server sungguhan.
 */
(function (global) {
  "use strict";

  const SESSION_KEY = "grt_auth_session_v1";

  const USER_CONFIG_URL = (() => {
    try {
      if (document.currentScript && document.currentScript.src) {
        return new URL("../data/user.json", document.currentScript.src).href;
      }
    } catch (e) {
      // Fallback di bawah
    }
    return window.location.pathname.includes("/pages/")
      ? "../data/user.json"
      : "./data/user.json";
  })();

  function isFileProtocol() {
    return window.location.protocol === "file:";
  }

  async function sha256Hex(plainText) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error(
        "Web Crypto API (SHA-256) tidak tersedia di origin ini. Jalankan aplikasi melalui http://localhost (Live Server) atau HTTPS (GitHub Pages)."
      );
    }

    const encoder = new TextEncoder();
    const data = encoder.encode(String(plainText));
    const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function loadUserConfig() {
    if (isFileProtocol()) {
      throw new Error(
        "Aplikasi dibuka langsung lewat file:// sehingga browser memblokir pembacaan data/user.json. Jalankan via VS Code Live Server, HTTP lokal (mis. python -m http.server), atau GitHub Pages."
      );
    }

    let response;
    try {
      response = await fetch(`${USER_CONFIG_URL}?t=${Date.now()}`, {
        cache: "no-store"
      });
    } catch (networkErr) {
      throw new Error(
        "Gagal mengambil data/user.json. Pastikan aplikasi dijalankan lewat server HTTP lokal (Live Server) atau GitHub Pages."
      );
    }

    if (!response.ok) {
      throw new Error(
        `File data/user.json tidak ditemukan atau gagal dimuat (HTTP ${response.status}).`
      );
    }

    let config;
    try {
      config = await response.json();
    } catch (parseErr) {
      throw new Error("Format JSON pada data/user.json tidak valid.");
    }

    if (!config || !config.username || !config.passwordHash) {
      throw new Error(
        "Konfigurasi data/user.json harus memiliki properti username dan passwordHash."
      );
    }

    return config;
  }

  async function login(usernameInput, passwordInput) {
    const username = String(usernameInput || "").trim();
    const password = String(passwordInput || "");

    if (!username || !password) {
      throw new Error("Username dan password wajib diisi.");
    }

    const config = await loadUserConfig();
    const inputHash = await sha256Hex(password);

    const expectedUser = String(config.username).trim().toLowerCase();
    const expectedHash = String(config.passwordHash).trim().toLowerCase();

    if (username.toLowerCase() !== expectedUser || inputHash !== expectedHash) {
      throw new Error("Username atau password salah. Periksa kembali kredensial Anda.");
    }

    const session = {
      username: config.username,
      displayName: config.displayName || config.username,
      loggedInAt: new Date().toISOString()
    };

    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function getSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.username ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function isAuthenticated() {
    return Boolean(getSession());
  }

  function requireAuth(loginUrl = "../index.html") {
    const session = getSession();
    if (!session) {
      window.location.replace(loginUrl);
      return null;
    }
    return session;
  }

  function logout() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  global.AuthService = {
    isFileProtocol,
    sha256Hex,
    loadUserConfig,
    login,
    getSession,
    isAuthenticated,
    requireAuth,
    logout
  };
})(window);
