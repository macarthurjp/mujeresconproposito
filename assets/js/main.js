document.addEventListener("DOMContentLoaded", function () {
  const body = document.body;
  const isAdminPage = body?.dataset.adminPage === "true";

  document.querySelectorAll("img[data-external-fallback]").forEach((image) => {
    image.addEventListener("error", function useLocalFallback() {
      const fallback = this.dataset.externalFallback;
      if (!fallback || this.dataset.fallbackApplied === "true") return;
      this.dataset.fallbackApplied = "true";
      this.src = fallback;
    });
  });

  const {
    getSupabaseBrowserClient,
    getTodayBirthdaysFromEdgeFunction,
    hasSupabaseConfig,
    sendAdminRegistrationEmailWithEdgeFunction,
    sendBirthdayEmailForNewMember,
    sendContactEmailWithEdgeFunction,
    sendContactToSupabase,
    sendJoinToSupabase,
    sendWelcomeEmailWithEdgeFunction,
    submitContactSecure,
    submitJoinSecure,
    uploadImageToSupabaseBucket
  } = window.McpSupabase || {};

  function formatTimeForDisplay(timeValue) {
    const match = String(timeValue || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return String(timeValue || "").trim();

    const hour24 = Number(match[1]);
    const minutes = match[2];
    if (Number.isNaN(hour24) || hour24 < 0 || hour24 > 23) return String(timeValue || "").trim();

    return minutes === "00" ? `${hour24}h` : `${hour24}h${minutes}`;
  }

  function platformEventIconClass(value) {
    const names = {
      "calendar-outline": "fa-calendar-days", "people-outline": "fa-people-group", "book-outline": "fa-book-open",
      "heart-outline": "fa-heart", "hand-left-outline": "fa-hands-praying", "business-outline": "fa-church",
      "chatbubble-ellipses-outline": "fa-comments", "musical-notes-outline": "fa-music", "mic-outline": "fa-microphone",
      "headset-outline": "fa-headphones", "sparkles-outline": "fa-wand-magic-sparkles", "leaf-outline": "fa-leaf",
      "flower-outline": "fa-spa", "sunny-outline": "fa-sun", "moon-outline": "fa-moon", "star-outline": "fa-star",
      "flame-outline": "fa-fire", "home-outline": "fa-house", "globe-outline": "fa-globe", "notifications-outline": "fa-bell",
      "camera-outline": "fa-camera", "videocam-outline": "fa-video", "gift-outline": "fa-gift"
    };
    return names[String(value || "").slice(4)] || "fa-calendar-days";
  }

  function getTimeInputValue(scheduleText) {
    const value = String(scheduleText || "").trim();
    if (!value) return "";

    const europeanHourMatch = value.match(/\b([01]?\d|2[0-3])h(?:([0-5]\d))?\b/i);
    if (europeanHourMatch) {
      return `${europeanHourMatch[1].padStart(2, "0")}:${europeanHourMatch[2] || "00"}`;
    }

    const twelveHourMatch = value.match(/\b(1[0-2]|0?[1-9]):([0-5]\d)\s*([AP]\.?M\.?)\b/i);
    if (twelveHourMatch) {
      let hour = Number(twelveHourMatch[1]);
      const minutes = twelveHourMatch[2];
      const period = twelveHourMatch[3].toUpperCase().replace(/\./g, "");
      if (period === "PM" && hour !== 12) hour += 12;
      if (period === "AM" && hour === 12) hour = 0;
      return `${String(hour).padStart(2, "0")}:${minutes}`;
    }

    const twentyFourHourMatch = value.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (twentyFourHourMatch) {
      return `${twentyFourHourMatch[1].padStart(2, "0")}:${twentyFourHourMatch[2]}`;
    }

    return "";
  }

  function getHourOptions(selectedHour = "") {
    const selected = String(selectedHour || "").padStart(2, "0");
    return Array.from({ length: 24 }, (_, hour) => {
      const value = String(hour).padStart(2, "0");
      const hour12 = hour % 12 || 12;
      const period = hour < 12 ? "AM" : "PM";
      const label = hour <= 12 ? `${hour12}:00 ${period}` : `${hour}h`;
      return `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`;
    }).join("");
  }

  function formatScheduleForAdmin(scheduleText) {
    const schedule = String(scheduleText || "").trim();
    const time = getTimeInputValue(schedule);
    if (!time) return schedule;

    const [hourText, minutes = "00"] = time.split(":");
    const hour24 = Number(hourText);
    const hour12 = hour24 % 12 || 12;
    const period = hour24 < 12 ? "AM" : "PM";
    const displayTime = hour24 <= 12
      ? `${hour12}:${minutes} ${period}`
      : (minutes === "00" ? `${hour24}h` : `${hour24}h${minutes}`);

    return schedule
      .replace(/\b([01]?\d|2[0-3])h(?:[0-5]\d)?\b/i, displayTime)
      .replace(/\b([01]?\d|2[0-3]):[0-5]\d(?:\s*[AP]\.?M\.?)?\b/i, displayTime);
  }

  function getMinuteOptions(selectedMinutes = "00") {
    const selected = String(selectedMinutes || "00").padStart(2, "0");
    return ["00", "15", "30", "45"].map((minutes) =>
      `<option value="${minutes}" ${minutes === selected ? "selected" : ""}>${minutes} min</option>`
    ).join("");
  }

  function splitTimeValue(timeValue) {
    const [hour = "00", minutes = "00"] = String(timeValue || "00:00").split(":");
    return {
      hour: hour.padStart(2, "0"),
      minutes: ["00", "15", "30", "45"].includes(minutes) ? minutes : "00"
    };
  }

  function combineTimeParts(hour, minutes) {
    if (hour === "" || hour == null) return "";
    return `${String(hour).padStart(2, "0")}:${String(minutes || "00").padStart(2, "0")}`;
  }

  const EVENT_WEEK_DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

  function joinSpanishList(items) {
    const cleanItems = Array.isArray(items) ? items.filter(Boolean) : [];
    if (cleanItems.length <= 1) return cleanItems[0] || "";
    if (cleanItems.length === 2) return `${cleanItems[0]} y ${cleanItems[1]}`;
    return `${cleanItems.slice(0, -1).join(", ")} y ${cleanItems[cleanItems.length - 1]}`;
  }

  function getScheduleParts(scheduleText) {
    const value = String(scheduleText || "").trim();
    const lowerValue = value.toLowerCase();
    const days = EVENT_WEEK_DAYS.filter((day) => lowerValue.includes(day.toLowerCase()));
    const frequency = lowerValue.includes("diario") || lowerValue.includes("lunes a viernes")
      ? "diario"
      : days.length >= 2
        ? "dos-veces"
        : "semanal";

    return {
      frequency,
      days,
      time: getTimeInputValue(value)
    };
  }

  function buildEventSchedule({ frequency, days, time }) {
    const selectedDays = Array.isArray(days) ? days.filter(Boolean) : [];
    const displayTime = formatTimeForDisplay(time);

    if (!displayTime) {
      throw new Error("Selecciona la hora del evento.");
    }

    if (frequency === "diario") {
      return `Diario · ${displayTime}`;
    }

    if (frequency === "semanal") {
      if (selectedDays.length !== 1) {
        throw new Error("Para un evento semanal, selecciona exactamente 1 día.");
      }
      return `${selectedDays[0]} · ${displayTime}`;
    }

    if (frequency === "dos-veces") {
      if (selectedDays.length !== 2) {
        throw new Error("Para dos veces a la semana, selecciona exactamente 2 días.");
      }
      return `${joinSpanishList(selectedDays)} · ${displayTime}`;
    }

    throw new Error("Selecciona una frecuencia válida.");
  }

  function updateScheduleDaysVisibility(frequencySelect, daysContainer) {
    if (!frequencySelect || !daysContainer) return;
    const isDaily = frequencySelect.value === "diario";
    daysContainer.classList.toggle("is-hidden", isDaily);
    daysContainer.querySelectorAll("input[type='checkbox']").forEach((checkbox) => {
      checkbox.disabled = isDaily;
      if (isDaily) checkbox.checked = false;
    });
  }

  /* -----------------------------------------
     PAÍSES
  ----------------------------------------- */
  const countries = window.McpFormOptions?.countries || [
    "Afganistán","Albania","Alemania","Andorra","Angola","Antigua y Barbuda",
    "Arabia Saudita","Argelia","Argentina","Armenia","Australia","Austria",
    "Azerbaiyán","Bahamas","Bangladés","Barbados","Baréin","Bélgica","Belice",
    "Benín","Bielorrusia","Bolivia","Bosnia y Herzegovina","Botsuana","Brasil",
    "Brunéi","Bulgaria","Burkina Faso","Burundi","Cabo Verde","Camboya","Camerún",
    "Canadá","Catar","Chad","Chile","China","Chipre","Colombia","Comoras","Congo",
    "Corea del Norte","Corea del Sur","Costa de Marfil","Costa Rica","Croacia",
    "Cuba","Dinamarca","Dominica","Ecuador","Egipto","El Salvador",
    "Emiratos Árabes Unidos","Eritrea","Eslovaquia","Eslovenia","España",
    "Estados Unidos","Estonia","Esuatini","Etiopía","Filipinas","Finlandia","Fiyi",
    "Francia","Gabón","Gambia","Georgia","Ghana","Granada","Grecia","Guatemala",
    "Guinea","Guinea-Bisáu","Guinea Ecuatorial","Guyana","Haití","Honduras",
    "Hungría","India","Indonesia","Irak","Irán","Irlanda","Islandia",
    "Islas Marshall","Islas Salomón","Israel","Italia","Jamaica","Japón","Jordania",
    "Kazajistán","Kenia","Kirguistán","Kiribati","Kuwait","Laos","Lesoto","Letonia",
    "Líbano","Liberia","Libia","Liechtenstein","Lituania","Luxemburgo",
    "Macedonia del Norte","Madagascar","Malasia","Malaui","Maldivas","Malí","Malta",
    "Marruecos","Mauricio","Mauritania","México","Micronesia","Moldavia","Mónaco",
    "Mongolia","Montenegro","Mozambique","Namibia","Nauru","Nepal","Nicaragua",
    "Níger","Nigeria","Noruega","Nueva Zelanda","Omán","Países Bajos","Pakistán",
    "Palaos","Panamá","Papúa Nueva Guinea","Paraguay","Perú","Polonia","Portugal",
    "Reino Unido","República Centroafricana","República Checa","República del Congo",
    "República Dominicana","Ruanda","Rumania","Rusia","Samoa",
    "San Cristóbal y Nieves","San Marino","San Vicente y las Granadinas",
    "Santa Lucía","Santo Tomé y Príncipe","Senegal","Serbia","Seychelles",
    "Sierra Leona","Singapur","Siria","Somalia","Sri Lanka","Sudáfrica","Sudán",
    "Sudán del Sur","Suecia","Suiza","Surinam","Tailandia","Tanzania","Tayikistán",
    "Timor Oriental","Togo","Tonga","Trinidad y Tobago","Túnez","Turkmenistán",
    "Turquía","Tuvalu","Ucrania","Uganda","Uruguay","Uzbekistán","Vanuatu",
    "Vaticano","Venezuela","Vietnam","Yemen","Zambia","Zimbabue","Otro"
  ];

  function fillCountrySelect(selectId) {
    const select = document.getElementById(selectId);
    if (!select) return;

    const currentOptions = Array.from(select.querySelectorAll("option")).map(opt => opt.value);
    countries.forEach(country => {
      if (!currentOptions.includes(country)) {
        const option = document.createElement("option");
        option.value = country;
        option.textContent = country;
        select.appendChild(option);
      }
    });
  }

  fillCountrySelect("pais_nacimiento");
  fillCountrySelect("pais_residencia");

  /* -----------------------------------------
     HELPERS
  ----------------------------------------- */
  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function getField(obj, keys = [], fallback = "") {
  for (const key of keys) {
    const value = obj?.[key];
    if (value != null && String(value).trim() !== "") {
      return value;
    }
  }
  return fallback;
}

function isImageUrl(value) {
  const url = String(value || "").trim();

  return /^https?:\/\/.+\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(url)
    || /^https?:\/\/.*(supabase|googleusercontent|drive\.google|cloudinary|images|img)/i.test(url);
}
   /* -----------------------------------------
     EVENTOS DINÁMICOS + CARRUSEL
  ----------------------------------------- */
  const eventsTrack = document.getElementById("eventsGrid");
  const eventsLeft = document.getElementById("eventsLeft");
  const eventsRight = document.getElementById("eventsRight");
  let eventsIndex = 0;

  let eventsStartX = 0;
  let eventsCurrentX = 0;
  let eventsIsDragging = false;
  let eventsAutoplay = null;

  function getEventsVisibleCount() {
    if (window.innerWidth <= 620) return 1;
    if (window.innerWidth <= 920) return 2;
    return 3;
  }

    function getEventsGap() {
    if (!eventsTrack) return 0;
    const styles = window.getComputedStyle(eventsTrack);
    return parseFloat(styles.gap || styles.columnGap || "0") || 0;
  }

    function getEventsCardWidth() {
    const cards = eventsTrack ? Array.from(eventsTrack.querySelectorAll(".card")) : [];
    if (!cards.length) return 0;
    return cards[0].offsetWidth || cards[0].getBoundingClientRect().width || 0;
  }

  function getEventsMaxIndex() {
    if (!eventsTrack) return 0;
    const cards = Array.from(eventsTrack.querySelectorAll(".card"));
    return Math.max(0, cards.length - getEventsVisibleCount());
  }

  function stopEventsAutoplay() {
    if (eventsAutoplay) {
      clearInterval(eventsAutoplay);
      eventsAutoplay = null;
    }
  }

  function startEventsAutoplay() {
    if (!eventsTrack) return;
    stopEventsAutoplay();

    const cards = Array.from(eventsTrack.querySelectorAll(".card"));
    const visibleCount = getEventsVisibleCount();

    if (cards.length <= visibleCount) return;

    eventsAutoplay = setInterval(() => {
      const maxIndex = getEventsMaxIndex();

      if (eventsIndex >= maxIndex) {
        eventsIndex = 0;
      } else {
        eventsIndex += 1;
      }

      updateEventsCarousel(true);
    }, 4500);
  }

  function refreshEventsCarousel() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        updateEventsCarousel(false);
      });
    });
  }

  function getEventsOffsetByIndex(index) {
    if (!eventsTrack) return 0;
    const cards = Array.from(eventsTrack.querySelectorAll(".card"));
    if (!cards.length || !cards[index]) return 0;
    return cards[index].offsetLeft;
  }

  function updateEventsCarousel(withAnimation = true) {
    if (!eventsTrack || !eventsLeft || !eventsRight) return;

    const cards = Array.from(eventsTrack.querySelectorAll(".card"));
    const visibleCount = getEventsVisibleCount();

    if (!cards.length) {
      eventsLeft.classList.add("hidden");
      eventsRight.classList.add("hidden");
      return;
    }

    const maxIndex = Math.max(0, cards.length - visibleCount);

    if (eventsIndex < 0) eventsIndex = 0;
    if (eventsIndex > maxIndex) eventsIndex = maxIndex;

    const cardWidth = getEventsCardWidth();
    const gap = getEventsGap();
    const scrollAmount = (cardWidth + gap) * eventsIndex;

    eventsTrack.scrollTo({
      left: scrollAmount,
      behavior: withAnimation ? "smooth" : "auto"
    });

    eventsLeft.classList.toggle("hidden", eventsIndex === 0 || cards.length <= visibleCount);
    eventsRight.classList.toggle("hidden", eventsIndex >= maxIndex || cards.length <= visibleCount);
  }

  function bindEventsSwipe() {
    if (!eventsTrack || eventsTrack.dataset.swipeBound === "events" || eventsTrack.dataset.disableTransformSwipe === "true") return;

    eventsTrack.addEventListener("touchstart", (e) => {
      if (!e.touches.length) return;
      stopEventsAutoplay();
      eventsIsDragging = true;
      eventsStartX = e.touches[0].clientX;
      eventsCurrentX = eventsStartX;
      eventsTrack.style.transition = "none";
    }, { passive: true });

    eventsTrack.addEventListener("touchmove", (e) => {
      if (!eventsIsDragging || !e.touches.length) return;

      eventsCurrentX = e.touches[0].clientX;
      const diff = eventsCurrentX - eventsStartX;

      const baseOffset = getEventsOffsetByIndex(eventsIndex);
      const dragOffset = baseOffset - diff;

      eventsTrack.style.transform = `translateX(-${Math.max(0, dragOffset)}px)`;
    }, { passive: true });

    eventsTrack.addEventListener("touchend", () => {
      if (!eventsIsDragging) return;
      eventsIsDragging = false;

      const diff = eventsCurrentX - eventsStartX;
      const threshold = 50;
      const maxIndex = getEventsMaxIndex();

      if (diff < -threshold && eventsIndex < maxIndex) {
        eventsIndex += 1;
      } else if (diff > threshold && eventsIndex > 0) {
        eventsIndex -= 1;
      }

      updateEventsCarousel(true);
      startEventsAutoplay();
    });

    eventsTrack.addEventListener("touchcancel", () => {
      eventsIsDragging = false;
      updateEventsCarousel(true);
      startEventsAutoplay();
    });

    eventsTrack.dataset.swipeBound = "events";
  }

  function bindEventsCarousel() {
    if (!eventsTrack || !eventsLeft || !eventsRight) return;

    if (eventsLeft.dataset.bound !== "true" && eventsLeft.dataset.bound !== "hard-fixed") {
      eventsLeft.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        stopEventsAutoplay();
        eventsIndex = Math.max(0, eventsIndex - 1);
        updateEventsCarousel(true);
        startEventsAutoplay();
      };
      eventsLeft.dataset.bound = "true";
    }

    if (eventsRight.dataset.bound !== "true" && eventsRight.dataset.bound !== "hard-fixed") {
      eventsRight.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        stopEventsAutoplay();
        eventsIndex = Math.min(getEventsMaxIndex(), eventsIndex + 1);
        updateEventsCarousel(true);
        startEventsAutoplay();
      };
      eventsRight.dataset.bound = "true";
    }

    eventsTrack.onmouseenter = stopEventsAutoplay;
    eventsTrack.onmouseleave = startEventsAutoplay;

    eventsLeft.onmouseenter = stopEventsAutoplay;
    eventsRight.onmouseenter = stopEventsAutoplay;
    eventsLeft.onmouseleave = startEventsAutoplay;
    eventsRight.onmouseleave = startEventsAutoplay;

    bindEventsSwipe();
    refreshEventsCarousel();
    startEventsAutoplay();
  }

  function renderEvents(events) {
    if (window.MCPMeetings) {
      window.MCPMeetings.render(Array.isArray(events) ? events : []);
      return;
    }
    const eventsGrid = document.getElementById("eventsGrid") || document.querySelector("#events .card-grid");
    if (!eventsGrid) {
      console.warn("No se encontró el contenedor de eventos (#eventsGrid o #events .card-grid)");
      return;
    }

    const rawItems = Array.isArray(events) ? events : [];

    const items = rawItems.map(item => {
      const schedule = getField(item, ["schedule", "horario", "Horario", "fecha", "Fecha"], "Próximamente");
      const title = getField(item, ["title", "titulo", "Titulo", "nombre", "Nombre"], "Actividad");
      const localSchedule = window.MCPSchedule
        ? window.MCPSchedule.localScheduleLabel({ titulo: title, horario: schedule, zona_horaria: item.zona_horaria })
        : null;
      return {
        icon: getField(item, ["icon", "Icon", "icono"], "✨"),
        title,
        schedule: localSchedule || schedule,
        link: getField(item, ["link", "Link", "url", "URL"], "#")
      };
    });

    function renderEventIcon(icon, title) {
      const safeIcon = String(icon || "✦").trim();

      if (isImageUrl(safeIcon)) {
        return `
          <div class="card-icon premium-icon event-image-icon">
            <img src="${escapeHtml(safeIcon)}" alt="${escapeHtml(title || "Icono del evento")}" loading="lazy">
          </div>
        `;
      }

      if (safeIcon.startsWith("ion:")) {
        return `<div class="card-icon premium-icon"><i class="fa-solid ${platformEventIconClass(safeIcon)}" aria-hidden="true"></i></div>`;
      }

      return `<div class="card-icon premium-icon">${escapeHtml(safeIcon || "✦")}</div>`;
    }

    eventsGrid.innerHTML = items.length ? items.map(item => `
      <div class="card">
        ${renderEventIcon(item.icon, item.title)}
        <h3>${escapeHtml(item.title || "Actividad")}</h3>
        <p><strong>${escapeHtml(item.schedule || "Próximamente")}</strong></p>
        <a class="btn" href="${escapeHtml(item.link || "#")}" target="_blank" rel="noopener noreferrer">Unirme</a>
      </div>
    `).join("") : `
      <div class="card">
        <div class="card-icon premium-icon">✦</div>
        <h3>Sin eventos publicados</h3>
        <p><strong>Agrega eventos desde el admin.</strong></p>
      </div>
    `;

    eventsGrid.scrollLeft = 0;
    eventsGrid.style.transform = "none";
    eventsGrid.style.transition = "none";
    eventsIndex = 0;
    bindEventsCarousel();

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        updateEventsCarousel(false);
        if (typeof window.mcpHardFixEventsArrows === "function") {
          window.mcpHardFixEventsArrows();
        }
      });
    });

    setTimeout(() => {
      if (typeof window.mcpHardFixEventsArrows === "function") {
        window.mcpHardFixEventsArrows();
      }
    }, 180);
  }
  /* -----------------------------------------
     CARRUSEL INVITADAS
  ----------------------------------------- */
  const inviteesTrack = document.getElementById("inviteesTrack");
  const inviteesLeft = document.getElementById("invLeft");
  const inviteesRight = document.getElementById("invRight");
  let inviteesIndex = 0;

  let inviteesStartX = 0;
  let inviteesCurrentX = 0;
  let inviteesIsDragging = false;
	  let inviteesAutoplay = null;
	  let inviteesMoved = false;
	  let hasSupabaseInviteesResponse = false;
	  let latestInvitees = [];
	  let inviteeFromQueryParamOpened = false;

  function getInviteesVisibleCount() {
    if (window.innerWidth <= 768) return 1;
    return 2;
  }

  function getInviteesGap() {
  if (!inviteesTrack) return 0;
  const styles = window.getComputedStyle(inviteesTrack);
  return parseFloat(styles.gap || styles.columnGap || "0") || 0;
  }

  function getInviteesCardWidth() {
    const cards = inviteesTrack ? Array.from(inviteesTrack.querySelectorAll(".card")) : [];
    if (!cards.length) return 0;
    return cards[0].offsetWidth || cards[0].getBoundingClientRect().width || 0;
  }

  function getInviteesMaxIndex() {
    if (!inviteesTrack) return 0;
    const cards = Array.from(inviteesTrack.querySelectorAll(".card"));
    return Math.max(0, cards.length - getInviteesVisibleCount());
  }

  function setInviteesTranslate(offset, withAnimation = true) {
    if (!inviteesTrack) return;
    inviteesTrack.style.transition = withAnimation
      ? "transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)"
      : "none";
    inviteesTrack.style.transform = `translateX(-${offset}px)`;
  }

  function getInviteesOffsetByIndex(index) {
    if (!inviteesTrack) return 0;
    const cards = Array.from(inviteesTrack.querySelectorAll(".card"));
    if (!cards.length || !cards[index]) return 0;
    return cards[index].offsetLeft;
  }

  function updateInviteesCarousel(withAnimation = true) {
    if (!inviteesTrack || !inviteesLeft || !inviteesRight) return;

    const cards = Array.from(inviteesTrack.querySelectorAll(".card"));
    const visibleCount = getInviteesVisibleCount();

    if (!cards.length) {
      setInviteesTranslate(0, withAnimation);
      inviteesLeft.classList.add("hidden");
      inviteesRight.classList.add("hidden");
      return;
    }

    const maxIndex = Math.max(0, cards.length - visibleCount);

    if (inviteesIndex < 0) inviteesIndex = 0;
    if (inviteesIndex > maxIndex) inviteesIndex = maxIndex;

    const offset = getInviteesOffsetByIndex(inviteesIndex);
    setInviteesTranslate(offset, withAnimation);

    inviteesLeft.classList.toggle("hidden", inviteesIndex === 0 || cards.length <= visibleCount);
    inviteesRight.classList.toggle("hidden", inviteesIndex >= maxIndex || cards.length <= visibleCount);
  }

  function goToInviteesIndex(newIndex) {
    inviteesIndex = newIndex;
    updateInviteesCarousel(true);
  }

  function stopInviteesAutoplay() {
    if (!inviteesAutoplay) return;
    window.clearInterval(inviteesAutoplay);
    inviteesAutoplay = null;
  }

  function startInviteesAutoplay() {
    stopInviteesAutoplay();
    if (!inviteesTrack || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const cards = Array.from(inviteesTrack.querySelectorAll(".card"));
    if (cards.length <= getInviteesVisibleCount()) return;

    inviteesAutoplay = window.setInterval(() => {
      const maxIndex = getInviteesMaxIndex();
      inviteesIndex = inviteesIndex >= maxIndex ? 0 : inviteesIndex + 1;
      updateInviteesCarousel(true);
    }, 5000);
  }

  function bindInviteesSwipe() {
    if (!inviteesTrack || inviteesTrack.dataset.swipeBound === "invitees") return;

    inviteesTrack.addEventListener("touchstart", (e) => {
      if (!e.touches.length) return;
      stopInviteesAutoplay();
      inviteesIsDragging = true;
      inviteesMoved = false;
      inviteesStartX = e.touches[0].clientX;
      inviteesCurrentX = inviteesStartX;
      inviteesTrack.style.transition = "none";
    }, { passive: true });

    inviteesTrack.addEventListener("touchmove", (e) => {
      if (!inviteesIsDragging || !e.touches.length) return;

      inviteesCurrentX = e.touches[0].clientX;
      const diff = inviteesCurrentX - inviteesStartX;

      if (Math.abs(diff) > 8) {
        inviteesMoved = true;
      }

      const baseOffset = getInviteesOffsetByIndex(inviteesIndex);
      const dragOffset = baseOffset - diff;

      inviteesTrack.style.transform = `translateX(-${Math.max(0, dragOffset)}px)`;
    }, { passive: true });

     inviteesTrack.addEventListener("touchend", () => {
      if (!inviteesIsDragging) return;
      inviteesIsDragging = false;

      const diff = inviteesCurrentX - inviteesStartX;
      const threshold = 50;
      const maxIndex = getInviteesMaxIndex();

      if (diff < -threshold && inviteesIndex < maxIndex) {
        inviteesIndex += 1;
      } else if (diff > threshold && inviteesIndex > 0) {
        inviteesIndex -= 1;
      }

      updateInviteesCarousel(true);

      setTimeout(() => {
        inviteesMoved = false;
      }, 0);
      startInviteesAutoplay();
    });

      inviteesTrack.addEventListener("touchcancel", () => {
      inviteesIsDragging = false;
      updateInviteesCarousel(true);
      inviteesMoved = false;
      startInviteesAutoplay();
    });

    inviteesTrack.dataset.swipeBound = "invitees";
  }

  function refreshInviteesCarousel() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        updateInviteesCarousel(false);
      });
    });
  }

  function bindInviteesCarousel() {
    if (!inviteesTrack || !inviteesLeft || !inviteesRight) return;

    if (inviteesLeft.dataset.bound !== "true") {
      inviteesLeft.onclick = () => {
        stopInviteesAutoplay();
        goToInviteesIndex(inviteesIndex - 1);
        startInviteesAutoplay();
      };
      inviteesLeft.dataset.bound = "true";
    }

    if (inviteesRight.dataset.bound !== "true") {
      inviteesRight.onclick = () => {
        stopInviteesAutoplay();
        goToInviteesIndex(inviteesIndex + 1);
        startInviteesAutoplay();
      };
      inviteesRight.dataset.bound = "true";
    }

    inviteesTrack.onmouseenter = stopInviteesAutoplay;
    inviteesTrack.onmouseleave = startInviteesAutoplay;
    inviteesLeft.onmouseenter = stopInviteesAutoplay;
    inviteesRight.onmouseenter = stopInviteesAutoplay;
    inviteesLeft.onmouseleave = startInviteesAutoplay;
    inviteesRight.onmouseleave = startInviteesAutoplay;

    bindInviteesSwipe();
    refreshInviteesCarousel();
    startInviteesAutoplay();
  }

  /* -----------------------------------------
     MENÚ HAMBURGUESA
  ----------------------------------------- */
    const menu = document.getElementById("nav-menu");
  const menuOverlay = document.getElementById("menu-overlay");
  const hamburger = document.querySelector(".hamburger");

  if (hamburger) {
    hamburger.setAttribute("aria-expanded", "false");
  }

  function syncHamburgerState() {
    const isOpen = !!(menu && (menu.classList.contains("open") || menu.classList.contains("show")));

    if (hamburger) {
      hamburger.classList.toggle("active", isOpen);
      hamburger.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }

    if (menuOverlay) {
      menuOverlay.classList.toggle("visible", isOpen);
    }
  }

  function closeMenu() {
    menu?.classList.remove("open");
    menu?.classList.remove("show");
    menu?.classList.remove("active");
    document.body.classList.remove("menu-open");
    menuOverlay?.classList.remove("visible");
    menuOverlay?.classList.remove("active");
    syncHamburgerState();
  }

  window.toggleMenu = function () {
    if (!menu) return;
    menu.classList.toggle("open");
    document.body.classList.toggle("menu-open", menu.classList.contains("open"));
    syncHamburgerState();
  };

  closeMenu();

  menuOverlay?.addEventListener("click", function () {
    closeMenu();
  });
    menu?.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
      if (window.innerWidth <= 850) {
        closeMenu();
      }
    });
  });

  /* -----------------------------------------
     LIGHTBOX GALERÍA
  ----------------------------------------- */
  let galleryImages = [];
  let galleryIndex = 0;
  let lightboxTouchStartX = 0;
  let lightboxTouchCurrentX = 0;
  let lightboxTouchActive = false;

  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxCounter = document.getElementById("lightbox-counter");
  const nextBtn = document.getElementById("next");
  const prevBtn = document.getElementById("prev");

  function updateLightboxCounter() {
  if (lightboxCounter) {
    lightboxCounter.textContent = `${galleryIndex + 1} / ${galleryImages.length}`;
  }
}
function isLightboxOpen() {
  return !!lightbox?.classList.contains("open");
}

function showPrevLightboxImage() {
  if (!galleryImages.length) return;
  galleryIndex = (galleryIndex - 1 + galleryImages.length) % galleryImages.length;
  if (lightboxImg) lightboxImg.src = galleryImages[galleryIndex];
  updateLightboxCounter();
}

function showNextLightboxImage() {
  if (!galleryImages.length) return;
  galleryIndex = (galleryIndex + 1) % galleryImages.length;
  if (lightboxImg) lightboxImg.src = galleryImages[galleryIndex];
  updateLightboxCounter();
}

function handleLightboxKeyboard(e) {
  if (!isLightboxOpen()) return;

  if (e.key === "ArrowLeft") {
    e.preventDefault();
    showPrevLightboxImage();
    return;
  }

  if (e.key === "ArrowRight") {
    e.preventDefault();
    showNextLightboxImage();
    return;
  }

  if (e.key === "Escape") {
    e.preventDefault();
    lightbox?.classList.remove("open");
  }
}
function setLightboxImage(src) {
  if (lightboxImg) lightboxImg.src = src;
}

function openLightboxFromImages(images = [], startIndex = 0) {
  if (!Array.isArray(images) || !images.length) return;

  galleryImages = images.filter(Boolean);
  if (!galleryImages.length) return;

  galleryIndex = Math.max(0, Math.min(startIndex, galleryImages.length - 1));
  setLightboxImage(galleryImages[galleryIndex]);
  lightbox?.classList.add("open");
  updateLightboxCounter();
}

function getVisibleActiveGalleryImages() {
  return Array.from(document.querySelectorAll(".gallery-row.active img"));
}

function openLightbox(src, index) {
  const visibleImgs = getVisibleActiveGalleryImages();
  const visibleSources = visibleImgs.map(img => img.src).filter(Boolean);

  if (visibleSources.length) {
    openLightboxFromImages(visibleSources, index);
    return;
  }

  if (!src) return;
  openLightboxFromImages([src], 0);
}

  function bindGalleryClicks() {
  document.querySelectorAll(".gallery-stack-card").forEach(card => {
    card.removeEventListener("click", handleGalleryStackClick);
    card.addEventListener("click", handleGalleryStackClick);

    card.removeEventListener("keydown", handleGalleryStackKeydown);
    card.addEventListener("keydown", handleGalleryStackKeydown);
  });
}

function handleGalleryStackClick(e) {
  const card = e.currentTarget;
  const images = JSON.parse(card.dataset.images || "[]").filter(Boolean);
  if (!images.length) return;

  openLightboxFromImages(images, 0);
}

function handleGalleryStackKeydown(e) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    handleGalleryStackClick({ currentTarget: e.currentTarget });
  }
}

  nextBtn?.addEventListener("click", function (e) {
  e.stopPropagation();
  showNextLightboxImage();
});

/* =========================================================
   MCP930 — HARD FIX EVENTOS ARROWS
   Este bloque va al final para sobrescribir cualquier lógica anterior.
========================================================= */
(function hardFixEventsArrows() {
  // Expose the function to window for programmatic calls
  function init() {
    window.mcpHardFixEventsArrows = init;
    const track = document.getElementById("eventsGrid");
    const left = document.getElementById("eventsLeft");
    const right = document.getElementById("eventsRight");

    if (!track || !left || !right) return;

    track.dataset.disableTransformSwipe = "true";

    track.style.overflowX = "auto";
    track.style.display = "flex";
    track.style.flexWrap = "nowrap";
    track.style.scrollBehavior = "smooth";
    track.style.transform = "none";
    track.style.transition = "none";
    track.style.webkitOverflowScrolling = "touch";

    function forceEventCardWidths() {
      const cardWidth = window.innerWidth <= 620
        ? "86vw"
        : window.innerWidth <= 920
          ? "calc((100% - 24px) / 2)"
          : "calc((100% - 48px) / 3)";

      track.querySelectorAll(".card").forEach(card => {
        card.style.flex = `0 0 ${cardWidth}`;
        card.style.width = cardWidth;
        card.style.minWidth = cardWidth;
        card.style.maxWidth = "none";
      });
    }

    forceEventCardWidths();

    function getAmount() {
      const firstCard = track.querySelector(".card");
      if (!firstCard) return 360;
      const styles = window.getComputedStyle(track);
      const gap = parseFloat(styles.gap || styles.columnGap || "0") || 24;
      return firstCard.getBoundingClientRect().width + gap;
    }

    function updateButtons() {
      forceEventCardWidths();

      const cards = Array.from(track.querySelectorAll(".card"));
      const visibleCount = window.innerWidth <= 620 ? 1 : window.innerWidth <= 920 ? 2 : 3;
      const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
      const current = track.scrollLeft;
      const canScroll = cards.length > visibleCount;

      left.classList.toggle("hidden", !canScroll || current <= 5);
      right.classList.toggle("hidden", !canScroll || current >= maxScroll - 5);

      left.disabled = !canScroll || current <= 5;
      right.disabled = !canScroll || current >= maxScroll - 5;

      left.setAttribute("aria-disabled", left.disabled ? "true" : "false");
      right.setAttribute("aria-disabled", right.disabled ? "true" : "false");

      left.style.pointerEvents = left.disabled ? "none" : "auto";
      right.style.pointerEvents = right.disabled ? "none" : "auto";
      left.style.opacity = left.disabled ? "0.35" : "1";
      right.style.opacity = right.disabled ? "0.35" : "1";
    }

    function move(direction) {
      track.style.transform = "none";
      track.style.transition = "none";
      track.scrollBy({
        left: direction * getAmount(),
        behavior: "smooth"
      });

      setTimeout(updateButtons, 80);
      setTimeout(updateButtons, 360);
      setTimeout(updateButtons, 700);
    }

    left.dataset.bound = "hard-fixed";
    right.dataset.bound = "hard-fixed";

    left.onclick = function (event) {
      event.preventDefault();
      event.stopPropagation();
      move(-1);
      return false;
    };

    right.onclick = function (event) {
      event.preventDefault();
      event.stopPropagation();
      move(1);
      return false;
    };

    track.addEventListener("scroll", updateButtons, { passive: true });
    window.addEventListener("resize", function () {
      track.style.transform = "none";
      forceEventCardWidths();
      updateButtons();
    });

    setTimeout(updateButtons, 100);
    setTimeout(updateButtons, 600);
    setTimeout(updateButtons, 1200);
    setTimeout(function () {
      forceEventCardWidths();
      updateButtons();
    }, 1500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();



prevBtn?.addEventListener("click", function (e) {
  e.stopPropagation();
  showPrevLightboxImage();
});

  lightbox?.addEventListener("click", function (e) {
    if (e.target.id === "lightbox") {
      lightbox.classList.remove("open");
    }
  });
  document.addEventListener("keydown", handleLightboxKeyboard);

  lightbox?.addEventListener("touchstart", function (e) {
  if (!isLightboxOpen() || !e.touches.length) return;
  lightboxTouchActive = true;
  lightboxTouchStartX = e.touches[0].clientX;
  lightboxTouchCurrentX = lightboxTouchStartX;
}, { passive: true });

lightbox?.addEventListener("touchmove", function (e) {
  if (!lightboxTouchActive || !e.touches.length) return;
  lightboxTouchCurrentX = e.touches[0].clientX;
}, { passive: true });

lightbox?.addEventListener("touchend", function () {
  if (!lightboxTouchActive) return;

  const diff = lightboxTouchCurrentX - lightboxTouchStartX;
  const threshold = 50;

  lightboxTouchActive = false;

  if (diff <= -threshold) {
    showNextLightboxImage();
    return;
  }

  if (diff >= threshold) {
    showPrevLightboxImage();
  }
});

lightbox?.addEventListener("touchcancel", function () {
  lightboxTouchActive = false;
});
  /* -----------------------------------------
     LIGHTBOX INVITADAS
  ----------------------------------------- */
  const inviteeLightbox = document.getElementById("invitee-lightbox");
  const inviteeImg = document.getElementById("invitee-lightbox-img");
  const inviteeName = document.getElementById("invitee-lightbox-name");
  const inviteeTitle = document.getElementById("invitee-lightbox-title");
  const inviteeClose = document.getElementById("invitee-lightbox-close");
  const inviteeShareBtn = document.getElementById("invitee-lightbox-share");
  let currentInvitee = { name: "", title: "", id: "" };

  window.openInviteeLightbox = function (img, name, title, id) {
    if (inviteeImg) inviteeImg.src = img;
    if (inviteeName) inviteeName.textContent = name;
    if (inviteeTitle) inviteeTitle.textContent = title;
    currentInvitee = { name, title, id: id || "" };
    inviteeLightbox?.classList.add("open");
  };

  inviteeClose?.addEventListener("click", function () {
    inviteeLightbox?.classList.remove("open");
  });

  inviteeLightbox?.addEventListener("click", function (e) {
    if (e.target.id === "invitee-lightbox") {
      inviteeLightbox.classList.remove("open");
    }
  });

  inviteeShareBtn?.addEventListener("click", async function () {
    const siteUrl = window.location.origin || "https://mcp930.org";
    const url = currentInvitee.id
      ? `${siteUrl}/i/${encodeURIComponent(currentInvitee.id)}.html`
      : `${siteUrl}/index.html#invitees`;
    const text = currentInvitee.title ? `${currentInvitee.name} — ${currentInvitee.title}` : currentInvitee.name;
    try {
      if (navigator.share) {
        await navigator.share({ title: currentInvitee.name || "Mujeres con Propósito", text, url });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        window.alert("Enlace copiado al portapapeles.");
      }
    } catch (error) {
      if (error?.name !== "AbortError") console.error(error);
    }
  });

  function openInviteeFromQueryParam() {
    if (inviteeFromQueryParamOpened) return;
    const id = new URLSearchParams(window.location.search).get("invitada");
    if (!id || !latestInvitees.length) return;
    const match = latestInvitees.find((item) => String(item.id) === String(id));
    if (!match) {
      if (hasSupabaseInviteesResponse) {
        inviteeFromQueryParamOpened = true;
        window.alert("No encontramos esa destacada. Puede que ya no esté activa.");
      }
      return;
    }
    inviteeFromQueryParamOpened = true;
    window.openInviteeLightbox(match.fotoUrl, match.nombre, match.titulo, match.id);
    document.getElementById("invitees")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* -----------------------------------------
     YOUTUBE LIGHTBOX
  ----------------------------------------- */
  (function initYoutubeLightbox() {
    const ytLightbox = document.getElementById("ytLightbox");
    const ytStage = document.getElementById("ytPlayerStage");
    const ytTitleEl = document.getElementById("ytLightboxTitle");
    const ytSubEl = document.getElementById("ytLightboxSub");
    const ytWatchLink = document.getElementById("ytWatchLink");
    const ytCloseBtn = document.getElementById("ytLightboxClose");
    if (!ytLightbox || !ytStage) return;

    function openYoutubeVideo(card) {
      const videoId = card.dataset.videoId;
      if (!videoId) return;

      ytStage.innerHTML = `<iframe src="https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0" title="${escapeHtml(card.dataset.title || "Video")}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
      if (ytTitleEl) ytTitleEl.textContent = card.dataset.title || "";
      if (ytSubEl) ytSubEl.textContent = card.dataset.sub || "";
      if (ytWatchLink) ytWatchLink.href = `https://www.youtube.com/watch?v=${videoId}`;
      ytLightbox.classList.add("open");
    }

    function closeYoutubeVideo() {
      ytLightbox.classList.remove("open");
      ytStage.innerHTML = "";
    }

    const ytGrid = document.getElementById("ytGrid");
    ytGrid?.addEventListener("click", (event) => {
      const card = event.target.closest(".yt-card");
      if (card) openYoutubeVideo(card);
    });
    ytGrid?.addEventListener("keydown", (event) => {
      const card = event.target.closest(".yt-card");
      if (!card) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openYoutubeVideo(card);
      }
    });

    ytCloseBtn?.addEventListener("click", closeYoutubeVideo);
    ytLightbox.addEventListener("click", (event) => {
      if (event.target === ytLightbox) closeYoutubeVideo();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && ytLightbox.classList.contains("open")) closeYoutubeVideo();
    });
  })();

  /* -----------------------------------------
     MODAL DONACIÓN
  ----------------------------------------- */
  const donateModal = document.getElementById("donateModal");
  const openDonateModalBtn = document.getElementById("openDonateModal");
  const openDonateFromMenuBtn = document.getElementById("openDonateFromMenu");
  const closeDonateModalBtn = document.getElementById("closeDonateModal");
  const donateModalContent = document.querySelector("#donateModal .modal-content");

  function openDonateModal(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    closeMenu();
    donateModal?.classList.add("open");
    donateModal?.dispatchEvent(new CustomEvent("mcp:open"));
    body.style.overflow = "hidden";
    window.mcpTrackAnalytics?.("begin_checkout", { currency: "EUR", value: 0, item_name: "Donación" });
  }

  function closeDonateModal(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    donateModal?.classList.remove("open");
    body.style.overflow = "";
  }

  openDonateModalBtn?.addEventListener("click", openDonateModal);
  openDonateFromMenuBtn?.addEventListener("click", openDonateModal);
  closeDonateModalBtn?.addEventListener("click", closeDonateModal);

  donateModal?.addEventListener("click", function (e) {
    if (e.target === donateModal) {
      closeDonateModal();
    }
  });

  donateModalContent?.addEventListener("click", function (e) {
    e.stopPropagation();
  });

  /* -----------------------------------------
     MODAL VISIÓN
  ----------------------------------------- */
  const visionModal = document.getElementById("visionModal");
  const openVisionModalBtn = document.getElementById("openVisionModal");
  const closeVisionModalBtn = document.getElementById("closeVisionModal");
  const visionModalContent = document.querySelector("#visionModal .modal-content");

  function openVisionModal(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    closeMenu();
    visionModal?.classList.add("open");
    body.style.overflow = "hidden";
  }

  function closeVisionModal(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    visionModal?.classList.remove("open");
    body.style.overflow = "";
  }

  openVisionModalBtn?.addEventListener("click", openVisionModal);
  closeVisionModalBtn?.addEventListener("click", closeVisionModal);

  visionModal?.addEventListener("click", function (e) {
    if (e.target === visionModal) {
      closeVisionModal();
    }
  });

  visionModalContent?.addEventListener("click", function (e) {
    e.stopPropagation();
  });

  /* -----------------------------------------
     MODAL UNIRSE
  ----------------------------------------- */
  const joinModal = document.getElementById("joinModal");
  const joinForm = document.getElementById("joinForm");
  const loadingOverlay = document.getElementById("loadingOverlay");
  const joinModalContent = document.querySelector("#joinModal .join-modal-content");

  const openJoinModalMenuBtn = document.getElementById("openJoinModalMenu");
  const openJoinModalHeroBtn = document.getElementById("openJoinModalHero");
  const openJoinModalSectionBtn = document.getElementById("openJoinModalSection");
  const closeJoinModalBtn = document.getElementById("closeJoinModal");

  const TURNSTILE_SITEKEY = "0x4AAAAAAEh_oJLzQvnRIJsH";
  let joinTurnstileWidgetId = null;
  let joinTurnstileToken = "";
  let contactTurnstileWidgetId = null;
  let contactTurnstileToken = "";

  function renderJoinTurnstileIfNeeded() {
    const container = document.getElementById("joinTurnstile");
    if (!container || joinTurnstileWidgetId !== null || !window.turnstile) return;
    joinTurnstileWidgetId = window.turnstile.render(container, {
      sitekey: TURNSTILE_SITEKEY,
      action: "join",
      callback: function (token) { joinTurnstileToken = token; },
      "expired-callback": function () { joinTurnstileToken = ""; },
      "error-callback": function () { joinTurnstileToken = ""; }
    });
  }

  function resetJoinTurnstile() {
    joinTurnstileToken = "";
    if (window.turnstile && joinTurnstileWidgetId !== null) {
      window.turnstile.reset(joinTurnstileWidgetId);
    }
  }

  function renderContactTurnstileIfNeeded() {
    const container = document.getElementById("contactTurnstile");
    if (!container || contactTurnstileWidgetId !== null || !window.turnstile) return;
    contactTurnstileWidgetId = window.turnstile.render(container, {
      sitekey: TURNSTILE_SITEKEY,
      action: "contact",
      callback: function (token) { contactTurnstileToken = token; },
      "expired-callback": function () { contactTurnstileToken = ""; },
      "error-callback": function () { contactTurnstileToken = ""; }
    });
  }

  function resetContactTurnstile() {
    contactTurnstileToken = "";
    if (window.turnstile && contactTurnstileWidgetId !== null) {
      window.turnstile.reset(contactTurnstileWidgetId);
    }
  }

  window.mcpOnTurnstileLoad = function () {
    renderContactTurnstileIfNeeded();
    if (joinModal?.classList.contains("open")) renderJoinTurnstileIfNeeded();
  };

  if (window.mcpTurnstileReady) {
    window.mcpOnTurnstileLoad();
  }

  function openJoinModal(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    closeMenu();
    joinModal?.classList.add("open");
    body.style.overflow = "hidden";
    window.mcpTrackAnalytics?.("form_start", { form_name: "unirse" });
    renderJoinTurnstileIfNeeded();
  }

  function closeJoinModal(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    joinModal?.classList.remove("open");
    body.style.overflow = "";
  }

  openJoinModalMenuBtn?.addEventListener("click", openJoinModal);
  openJoinModalHeroBtn?.addEventListener("click", openJoinModal);
  openJoinModalSectionBtn?.addEventListener("click", openJoinModal);
  closeJoinModalBtn?.addEventListener("click", closeJoinModal);

  joinModal?.addEventListener("click", function (e) {
    if (e.target === joinModal) {
      closeJoinModal();
    }
  });

  joinModalContent?.addEventListener("click", function (e) {
    if (e.target.closest(".iti")) return;
    e.stopPropagation();
  });

  function shouldAutoOpenJoinModal() {
    const params = new URLSearchParams(window.location.search);
    const formParam = (params.get("form") || "").toLowerCase();
    const hash = (window.location.hash || "").toLowerCase();
    return formParam === "unirse" || formParam === "join" || hash === "#formulario" || hash === "#unirse" || hash === "#join";
  }

  if (shouldAutoOpenJoinModal()) {
    window.setTimeout(() => {
      openJoinModal();
      document.getElementById("nombre")?.focus();
    }, 250);
  }

  /* -----------------------------------------
     FORMULARIO UNIRSE
  ----------------------------------------- */
  const joinMessage = document.getElementById("joinMessage");

  function showJoinMessage(message, type) {
    if (!joinMessage) {
      alert(message);
      return;
    }

    joinMessage.textContent = message;
    joinMessage.className = type === "ok" ? "form-message ok" : "form-message err";
    joinMessage.style.display = "block";
  }

  function clearJoinMessage() {
    if (!joinMessage) return;
    joinMessage.textContent = "";
    joinMessage.className = "form-message";
    joinMessage.style.display = "none";
  }

  function normalizeJoinPhone(phone) {
    return String(phone || "").replace(/[^\d+]/g, "").trim();
  }

  function sanitizeJoinName(value) {
    return String(value || "")
      .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ' -]/g, "")
      .replace(/\s{2,}/g, " ")
      .trimStart();
  }

  function sanitizeJoinPhone(value) {
    const cleaned = String(value || "").replace(/[^\d+]/g, "");
    return cleaned.replace(/(?!^)\+/g, "");
  }

  function sanitizeJoinChildren(value) {
    return String(value || "").replace(/[^\d]/g, "");
  }

  function createRegistrationId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();

    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
    return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
  }

  function bindJoinInputSanitizers() {
    const nameFields = [
      document.getElementById("nombre"),
      document.getElementById("apellido")
    ];
    const childrenField = document.getElementById("hijos");

    nameFields.forEach((field) => {
      field?.addEventListener("input", function () {
        const sanitized = sanitizeJoinName(this.value);
        if (this.value !== sanitized) this.value = sanitized;
      });
    });

    childrenField?.addEventListener("input", function () {
      const sanitized = sanitizeJoinChildren(this.value);
      if (this.value !== sanitized) this.value = sanitized;
    });
  }

  bindJoinInputSanitizers();

  async function initPhoneCountrySelect() {
    const phoneField = document.getElementById("telefono");
    if (!phoneField || typeof window.intlTelInput !== "function") return null;

    let i18n;
    try {
      const module = await import("https://cdn.jsdelivr.net/npm/intl-tel-input@24.8.2/build/js/i18n/es/index.js");
      i18n = module.default;
    } catch (error) {
      console.warn("No se pudo cargar el idioma español del selector de país.", error);
    }

    const iti = window.intlTelInput(phoneField, {
      initialCountry: "us",
      preferredCountries: ["us", "do", "es"],
      separateDialCode: true,
      dropdownContainer: document.body,
      ...(i18n ? { i18n } : {})
    });

    window.mcpPhoneInput = iti;

    const selectedCountryEl = phoneField.closest(".iti")?.querySelector(".iti__selected-country");

    function syncTelefonoPadding() {
      if (!selectedCountryEl) return;
      const selectedRect = selectedCountryEl.getBoundingClientRect();
      const inputRect = phoneField.getBoundingClientRect();
      if (!selectedRect.width || !inputRect.width) return;
      const padding = Math.ceil(selectedRect.right - inputRect.left) + 10;
      phoneField.style.setProperty("--telefono-padding-left", `${padding}px`);
    }

    if (selectedCountryEl && typeof ResizeObserver === "function") {
      new ResizeObserver(syncTelefonoPadding).observe(selectedCountryEl);
    }
    phoneField.addEventListener("countrychange", syncTelefonoPadding);
    syncTelefonoPadding();

    return iti;
  }

  initPhoneCountrySelect();

  function getJoinPhoneValue() {
    const phoneField = document.getElementById("telefono");
    if (window.mcpPhoneInput?.getNumber) {
      const fullNumber = window.mcpPhoneInput.getNumber();
      if (fullNumber) return fullNumber;
    }
    return sanitizeJoinPhone(phoneField?.value || "").trim();
  }

  function isAdultBirthDate(dateString) {
    if (!dateString) return false;

    const birthDate = new Date(dateString + "T00:00:00");
    if (Number.isNaN(birthDate.getTime())) return false;

    const today = new Date();
    const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    if (birthDate >= todayOnly) {
      return false;
    }

    let age = todayOnly.getFullYear() - birthDate.getFullYear();
    const monthDiff = todayOnly.getMonth() - birthDate.getMonth();

    if (monthDiff < 0 || (monthDiff === 0 && todayOnly.getDate() < birthDate.getDate())) {
      age -= 1;
    }

    return age >= 18;
  }

  function validateJoinFormFrontend(payload) {
    // Validar campos uno por uno para detectar exactamente cuál falla
    if (!payload.nombre) return "Falta el nombre.";
    if (!payload.apellido) return "Falta el apellido.";
    if (!payload.email) return "Falta el correo.";
    if (!payload.telefono) return "Falta el teléfono.";
    if (!payload.fecha_nacimiento) return "Falta la fecha de nacimiento.";
    if (!payload.pais_nacimiento) return "Falta el país de nacimiento.";
    if (!payload.pais_residencia) return "Falta el país donde vive.";
    if (!payload.cristiana) return "Falta indicar si eres cristiana.";
    if (!payload.comunidad) return "Falta seleccionar la comunidad.";

    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email);
    if (!emailOk) {
      return "El correo no es válido.";
    }

    const nameOk = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' -]{2,}$/.test(payload.nombre);
    if (!nameOk) {
      return "El nombre solo puede tener letras, espacios, apóstrofe o guion.";
    }

    const lastNameOk = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' -]{2,}$/.test(payload.apellido);
    if (!lastNameOk) {
      return "El apellido solo puede tener letras, espacios, apóstrofe o guion.";
    }

    const phoneClean = normalizeJoinPhone(payload.telefono);
    if (!/^\+?\d{7,15}$/.test(phoneClean)) {
      return "El teléfono no es válido.";
    }

    if (window.mcpPhoneInput?.isValidNumber && !window.mcpPhoneInput.isValidNumber()) {
      return "El teléfono no es válido para el país seleccionado.";
    }

    if (!/^\d+$/.test(String(payload.hijos || "0")) || Number(payload.hijos || 0) < 0) {
      return "La cantidad de hijos debe ser un número válido.";
    }

    // Validar fecha futura primero
    const birthDate = new Date(payload.fecha_nacimiento);
    const today = new Date();
    if (birthDate >= today) {
      return "La fecha de nacimiento no puede ser hoy o futura.";
    }

    // Validar mayoría de edad
    if (!isAdultBirthDate(payload.fecha_nacimiento)) {
      return "Debes ser mayor de 18 años para registrarte.";
    }

    return "";
  }

  joinForm?.addEventListener("submit", async function (e) {
    e.preventDefault();
    clearJoinMessage();

    const submitBtn = joinForm.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn ? submitBtn.textContent : "Enviar";

    const payload = {
      id: createRegistrationId(),
      action: "register",
      nombre: sanitizeJoinName(document.getElementById("nombre")?.value || "").trim(),
      apellido: sanitizeJoinName(document.getElementById("apellido")?.value || "").trim(),
      email: document.getElementById("email")?.value.trim() || "",
      telefono: getJoinPhoneValue(),
      fecha_nacimiento: document.getElementById("fecha_nacimiento")?.value.trim() || "",
      estatus_matrimonial: document.getElementById("estatus_matrimonial")?.value.trim() || "",
      pais_nacimiento: document.getElementById("pais_nacimiento")?.value.trim() || "",
      pais_residencia: document.getElementById("pais_residencia")?.value.trim() || "",
      cristiana: document.getElementById("cristiana")?.value.trim() || "",
      comunidad: document.getElementById("comunidad")?.value.trim() || "",
      comments: document.getElementById("comments")?.value.trim() || document.getElementById("comentarios")?.value.trim() || "",
      hijos: sanitizeJoinChildren(document.getElementById("hijos")?.value || document.getElementById("cantidad_hijos")?.value || "0") || "0"
    };

    const frontendError = validateJoinFormFrontend(payload);
    if (frontendError) {
      showJoinMessage(frontendError, "err");
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Enviando...";
    }

    if (loadingOverlay) loadingOverlay.style.display = "flex";

    try {
      if (!hasSupabaseConfig()) {
        throw new Error("Supabase no está configurado.");
      }

      if (!joinTurnstileToken) {
        const error = new Error("Falta verificación de seguridad.");
        error.userMessage = "Por favor completa la verificación de seguridad antes de enviar.";
        throw error;
      }

      payload.turnstileToken = joinTurnstileToken;

      const result = await submitJoinSecure(payload);
      window.mcpTrackAnalytics?.("generate_lead", { form_name: "unirse" });

      // --- Begin new success flow for gracias-unirse.html ---
      const nombreBienvenida = encodeURIComponent(payload.nombre || "");
      const emailBienvenida = encodeURIComponent(payload.email || "");
      const notificationStatus = result?.notificationsSent === false ? "&avisos=pendientes" : "";

      closeJoinModal();
      if (loadingOverlay) loadingOverlay.style.display = "none";
      if (joinForm) joinForm.reset();

      setTimeout(function () {
        window.location.href = `gracias-unirse.html?nombre=${nombreBienvenida}&email=${emailBienvenida}${notificationStatus}`;
      }, 500);
      // --- End new success flow ---
    } catch (error) {
      if (loadingOverlay) loadingOverlay.style.display = "none";

      if (error.message === "duplicate") {
        error.userMessage = "Este correo o teléfono ya está registrado. Si ya llenaste el formulario, no necesitas enviarlo otra vez.";
      } else if (error.message === "Verificación de seguridad fallida.") {
        error.userMessage = "No pudimos verificar que eres humano. Intenta de nuevo.";
      }

      showJoinMessage(error.userMessage || "Ocurrió un error al enviar el formulario. Intenta de nuevo.", "err");
      console.error("Error en registro:", error);
      // Do NOT close the join modal on error
    } finally {
      resetJoinTurnstile();
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
      // Ensure loadingOverlay is hidden unless on gracias-unirse.html
      if (loadingOverlay && !window.location.href.includes("gracias-unirse.html")) {
        loadingOverlay.style.display = "none";
      }
    }
  });

  /* -----------------------------------------
   GALERÍA DINÁMICA APILADA POR REGIÓN + BLOQUES
   Estados Unidos / RD / Europa
----------------------------------------- */
function normalizeGalleryText(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function normalizeObjectKey(key) {
  return String(key || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[/\\s_-]+/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function getGalleryField(item, keys = []) {
  for (const key of keys) {
    const value = item?.[key];
    if (value != null && String(value).trim() !== "") {
      return value;
    }
  }

  if (item && typeof item === "object") {
    const normalizedKeys = keys.map(normalizeObjectKey);
    for (const [rawKey, rawValue] of Object.entries(item)) {
      if (rawValue == null || String(rawValue).trim() === "") continue;
      const normalizedKey = normalizeObjectKey(rawKey);
      if (normalizedKeys.some(k => normalizedKey === k || normalizedKey.includes(k) || k.includes(normalizedKey))) {
        return rawValue;
      }
    }
  }

  return "";
}

function getGalleryPhotoUrl(item) {
  return getGalleryField(item, ["fotoUrl", "fotoURL", "FotoURL", "foto", "Foto", "photo", "photoUrl", "photoURL", "image", "imagen", "url", "img", "imagenUrl", "imageUrl"]);
}

function isGalleryPortada(item) {
  const rawValue = normalizeGalleryText(getGalleryField(item, ["portada", "Portada"]));
  return ["si", "sí", "true", "1"].includes(rawValue);
}

function isGalleryItemActive(item) {
  const rawValue = normalizeGalleryText(
    getGalleryField(item, ["activa", "Activa", "active", "estado"])
  );

  if (!rawValue) return true;

  return ["si", "sí", "true", "1", "activo", "activa"].includes(rawValue);
}

function getActiveGalleryRowId() {
  return document.querySelector(".gallery-row.active")?.id || "usa";
}

function getGalleryRegionKey(categoria) {
  const value = normalizeGalleryText(categoria);

  if (value === "estados unidos" || value === "usa" || value === "eeuu") {
    return "usa";
  }

  if (value === "republica dominicana" || value === "república dominicana" || value === "rd") {
    return "rd";
  }

  if (value === "europa" || value === "eu") {
    return "eu";
  }

  return "";
}

function getGalleryBlockTitle(item) {
  return String(
    getGalleryField(item, ["texto", "Texto", "actividad", "Actividad", "titulo", "Titulo"]) || "Actividad"
  ).trim() || "Actividad";
}

function getGalleryOrder(item, fallbackIndex) {
  const raw = Number(getGalleryField(item, ["orden", "Orden"]));
  return Number.isFinite(raw) ? raw : fallbackIndex + 1;
}

function getLocalInviteesFallback() {
  return [
    { foto: "assets/images/gabriela.webp", nombre: "Gabriela", titulo: "Líder de Comunidad", activa: true, orden: 1 },
    { foto: "assets/images/yunilda.webp", nombre: "Yunilda", titulo: "Mentora Espiritual", activa: true, orden: 2 },
    { foto: "assets/images/tu-foto.webp", nombre: "Invitada Especial", titulo: "Conferencista", activa: true, orden: 3 }
  ];
}

function getLocalGalleryFallback() {
  return [
    { categoria: "Estados Unidos", foto: "assets/images/IMG_8253.webp", texto: "Reunión de Liderazgo", orden: 1 },
    { categoria: "Estados Unidos", foto: "assets/images/IMG_8254.webp", texto: "Círculo de Oración", orden: 2 },
    { categoria: "República Dominicana", foto: "assets/images/IMG_8260.webp", texto: "Encuentro de Mujeres", orden: 1 },
    { categoria: "República Dominicana", foto: "assets/images/IMG_8257.webp", texto: "Taller de Propósito", orden: 2 },
    { categoria: "Europa", foto: "assets/images/IMG_8290.webp", texto: "Retiro Espiritual", orden: 1 },
    { categoria: "Europa", foto: "assets/images/IMG_8291.webp", texto: "Jornada de Fe", orden: 2 }
  ];
}

function getLocalYoutubeFallback() {
  return [
    { video_id: "LEe3mHoKObc", titulo: "De vuelta al Génesis", subtitulo: "Conferencia con Xiomery Mercedes", etiqueta: "Conferencia", orden: 1, activa: true },
    { video_id: "43l_c5h5crs", titulo: "Finanzas de Pareja", subtitulo: "Conferencia con Diana Rosario", etiqueta: "Conferencia", orden: 2, activa: true },
    { video_id: "cLrY0E1u0j0", titulo: "Mujeres que Emprenden", subtitulo: "Conferencia con Merary Pacheco", etiqueta: "Conferencia", orden: 3, activa: true }
  ];
}

function renderYoutubeVideos(videos) {
  const grid = document.getElementById("ytGrid");
  if (!grid) return;

  let items = Array.isArray(videos)
    ? videos.filter((item) => item && item.video_id && item.activa !== false)
    : [];

  // Use the bundled examples only when the remote source was unavailable.
  // A successful empty result means the administrator intentionally removed
  // or disabled every video, so the section must stay empty.
  if (!Array.isArray(videos)) {
    items = getLocalYoutubeFallback();
  }

  const gradients = ["yt-grad-1", "yt-grad-2", "yt-grad-3"];

  grid.innerHTML = items.map((item, index) => {
    const videoId = escapeHtml(item.video_id);
    const title = item.titulo || "Video";
    const sub = item.subtitulo || "";
    const tag = item.etiqueta || "Conferencia";

    return `
      <article class="yt-card" tabindex="0" role="button" data-video-id="${videoId}" data-title="${escapeHtml(title)}" data-sub="${escapeHtml(sub)}" aria-label="Reproducir: ${escapeHtml(title)}">
        <div class="yt-thumb ${gradients[index % gradients.length]}">
          <img src="https://img.youtube.com/vi/${videoId}/hqdefault.jpg" alt="" loading="lazy" decoding="async" data-external-fallback="assets/images/og-preview.png" />
          <span class="yt-tag">${escapeHtml(tag)}</span>
          <div class="yt-play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>
        </div>
        <div class="yt-body">
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml(sub)}</p>
        </div>
      </article>
    `;
  }).join("");

  grid.querySelectorAll("img[data-external-fallback]").forEach((image) => {
    image.addEventListener("error", function useLocalFallback() {
      const fallback = this.dataset.externalFallback;
      if (!fallback || this.dataset.fallbackApplied === "true") return;
      this.dataset.fallbackApplied = "true";
      this.src = fallback;
    });
  });
}

function createGalleryBlock(title, items) {
  const block = document.createElement("div");
  block.className = "gallery-activity-block";

  const heading = document.createElement("h3");
  heading.className = "gallery-activity-title";
  heading.textContent = title;
  block.appendChild(heading);

  const stack = document.createElement("div");
  stack.className = "gallery-stack-card";
  stack.setAttribute("role", "button");
  stack.setAttribute("tabindex", "0");

  const sortedItems = [...items].sort((a, b) => Number(isGalleryPortada(b)) - Number(isGalleryPortada(a)));
  const imageList = sortedItems.map(item => getGalleryPhotoUrl(item)).filter(Boolean);
  stack.dataset.images = JSON.stringify(imageList);
  stack.dataset.title = title;

  const previewImages = imageList.length >= 3
    ? imageList.slice(0, 3)
    : [...imageList, ...imageList].slice(0, Math.max(1, imageList.length));

  previewImages.forEach((src, index) => {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.loading = "lazy";
    img.className = `gallery-stack-photo stack-${Math.min(index + 1, 3)}`;
    stack.appendChild(img);
  });

  const overlay = document.createElement("div");
  overlay.className = "gallery-stack-overlay";
  overlay.innerHTML = `
    <span class="gallery-stack-label">Ver fotos</span>
    <span class="gallery-stack-count">${imageList.length} fotos</span>
  `;
  stack.appendChild(overlay);

  block.appendChild(stack);
  return block;
}

const galleryPageByRegion = { usa: 0, rd: 0, eu: 0 };

function getGalleryPageSize() {
  return 3;
}

function getActiveGalleryBlocks() {
  const activeRow = document.querySelector(".gallery-row.active");
  return activeRow ? Array.from(activeRow.querySelectorAll(".gallery-activity-block")) : [];
}

function updateGalleryCategoryPagination() {
  const activeRow = document.querySelector(".gallery-row.active");
  const prevBtn = document.getElementById("galleryPrev");
  const nextBtn = document.getElementById("galleryNext");
  if (!activeRow || !prevBtn || !nextBtn) return;

  const regionId = activeRow.id || "usa";
  const blocks = getActiveGalleryBlocks();
  const pageSize = getGalleryPageSize();
  const maxPage = Math.max(0, Math.ceil(blocks.length / pageSize) - 1);
  const page = Math.min(galleryPageByRegion[regionId] || 0, maxPage);
  galleryPageByRegion[regionId] = page;

  blocks.forEach((block, index) => {
    const isVisible = index >= page * pageSize && index < (page + 1) * pageSize;
    block.hidden = !isVisible;
  });

  const shouldShowArrows = blocks.length > pageSize;
  prevBtn.style.display = shouldShowArrows ? "" : "none";
  nextBtn.style.display = shouldShowArrows ? "" : "none";
  prevBtn.disabled = page === 0;
  nextBtn.disabled = page >= maxPage;
  prevBtn.classList.toggle("hidden", !shouldShowArrows || page === 0);
  nextBtn.classList.toggle("hidden", !shouldShowArrows || page >= maxPage);
}

function bindGalleryCategoryPagination() {
  const prevBtn = document.getElementById("galleryPrev");
  const nextBtn = document.getElementById("galleryNext");
  if (!prevBtn || !nextBtn || prevBtn.dataset.bound === "gallery-categories") return;

  prevBtn.addEventListener("click", () => {
    const regionId = getActiveGalleryRowId();
    galleryPageByRegion[regionId] = Math.max(0, (galleryPageByRegion[regionId] || 0) - 1);
    updateGalleryCategoryPagination();
  });

  nextBtn.addEventListener("click", () => {
    const regionId = getActiveGalleryRowId();
    galleryPageByRegion[regionId] = (galleryPageByRegion[regionId] || 0) + 1;
    updateGalleryCategoryPagination();
  });

  prevBtn.dataset.bound = "gallery-categories";
  nextBtn.dataset.bound = "gallery-categories";
}

function renderGaleria(galeria) {
  const usa = document.getElementById("usa");
  const rd = document.getElementById("rd");
  const eu = document.getElementById("eu");

  if (!usa || !rd || !eu) {
    console.error("No se encontraron los contenedores de galería: #usa, #rd, #eu");
    return;
  }

  usa.innerHTML = "";
  rd.innerHTML = "";
  eu.innerHTML = "";

  let galeriasValidas = Array.isArray(galeria)
    ? galeria.filter(item => item && getGalleryPhotoUrl(item) && isGalleryItemActive(item))
    : [];

  if (!galeriasValidas.length) {
    galeriasValidas = getLocalGalleryFallback();
  }

  console.log("Galería recibida:", galeriasValidas);

  const grouped = {
    usa: new Map(),
    rd: new Map(),
    eu: new Map()
  };

  galeriasValidas.forEach((item, index) => {
    const regionKey = getGalleryRegionKey(
  getGalleryField(item, ["categoria", "Categoria", "category"])
);
    if (!regionKey) {
      console.warn(
  "Categoría no reconocida:",
  getGalleryField(item, ["categoria", "Categoria", "category"])
);
      return;
    }

    const blockTitle = getGalleryBlockTitle(item);
    const blockKey = normalizeGalleryText(blockTitle) || `actividad-${index}`;

    if (!grouped[regionKey].has(blockKey)) {
      grouped[regionKey].set(blockKey, {
        title: blockTitle,
        order: getGalleryOrder(item, index),
        items: []
      });
    }

    grouped[regionKey].get(blockKey).items.push(item);
  });

  [
    { id: "usa", element: usa },
    { id: "rd", element: rd },
    { id: "eu", element: eu }
  ].forEach(region => {
    const blocks = Array.from(grouped[region.id].values())
      .sort((a, b) => a.order - b.order);

    blocks.forEach(blockData => {
      const block = createGalleryBlock(blockData.title, blockData.items);
      region.element.appendChild(block);
    });
  });

  document.querySelectorAll(".tab").forEach(tab => tab.classList.remove("active"));
  document.querySelectorAll(".gallery-row").forEach(row => row.classList.remove("active"));

  const usaTab = document.querySelector('.tab[data-target="usa"]');
  const rdTab = document.querySelector('.tab[data-target="rd"]');
  const euTab = document.querySelector('.tab[data-target="eu"]');

  if (usa.children.length > 0) {
    usa.classList.add("active");
    usaTab?.classList.add("active");
  } else if (rd.children.length > 0) {
    rd.classList.add("active");
    rdTab?.classList.add("active");
  } else if (eu.children.length > 0) {
    eu.classList.add("active");
    euTab?.classList.add("active");
  } else {
    usa.classList.add("active");
    usaTab?.classList.add("active");
  }

  galleryPageByRegion.usa = 0;
  galleryPageByRegion.rd = 0;
  galleryPageByRegion.eu = 0;
  bindGalleryCategoryPagination();
  updateGalleryCategoryPagination();

  requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    updateGalleryCategoryPagination();
    bindGalleryClicks();
  });
});
}

  /* -----------------------------------------
     INVITADAS DINÁMICAS
  ----------------------------------------- */
    function renderInvitees(invitees) {
    const grid = document.getElementById("inviteesTrack");
    if (!grid) return;

    let normalizedInvitees = Array.isArray(invitees)
      ? invitees.map((item, index) => {
          const activaRaw = normalizeGalleryText(getField(item, ["activa", "Activa", "active", "Active"], "Sí"));
          return {
            id: getField(item, ["id", "Id", "ID"], ""),
            fotoUrl: getField(item, ["fotoUrl", "fotoURL", "FotoURL", "fotourl", "FotoUrl", "foto_url", "Foto URL", "FotoURL", "foto", "Foto", "imagen", "image", "photo", "photoUrl", "photoURL", "url"]),
            nombre: getField(item, ["nombre", "Nombre", "name", "Name"], "Invitada"),
            titulo: getField(item, ["titulo", "Titulo", "título", "Título", "title", "Title"], ""),
            activa: !["no", "false", "0", "inactiva", "inactivo"].includes(activaRaw),
            orden: Number(getField(item, ["orden", "Orden", "order", "Order"], index + 1)) || index + 1,
            inscripcionAbierta: item.inscripcion_abierta === true,
            fechaEvento: item.fecha_evento || null,
            lugar: item.lugar || "",
            cupo: item.cupo ?? null
          };
        })
          .filter(item => item.fotoUrl && item.activa)
          .sort((a, b) => a.orden - b.orden)
      : [];

	    if (!normalizedInvitees.length && !hasSupabaseInviteesResponse) {
	      normalizedInvitees = getLocalInviteesFallback();
	    }

	    if (!normalizedInvitees.length) {
	      stopInviteesAutoplay();
	      grid.innerHTML = `
	        <div class="card">
	          <h3>Sin destacadas publicadas</h3>
	          <p class="invitee-title">Activa o agrega destacadas desde el admin.</p>
	        </div>
	      `;
	      updateInviteesCarousel();
	      return;
	    }

    latestInvitees = normalizedInvitees;

    grid.innerHTML = normalizedInvitees.map(item => `
  <div class="card${item.inscripcionAbierta ? " has-signup" : ""}"
       data-id="${escapeHtml(item.id)}"
       data-foto="${escapeHtml(item.fotoUrl)}"
       data-nombre="${escapeHtml(item.nombre)}"
       data-titulo="${escapeHtml(item.titulo)}">
    <img src="${escapeHtml(item.fotoUrl)}" alt="${escapeHtml(item.nombre)}">
    <h3>${escapeHtml(item.nombre)}</h3>
    <p class="invitee-title">${escapeHtml(item.titulo)}</p>
    ${item.inscripcionAbierta ? `<span class="invitee-tag" data-signup="${escapeHtml(item.id)}"><i class="fa-solid fa-ticket" aria-hidden="true"></i> Inscripción</span><button type="button" class="invitee-details" data-signup="${escapeHtml(item.id)}" aria-label="Ver detalles de la inscripción de ${escapeHtml(item.nombre)}">Ver detalles <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>` : ""}
  </div>
`).join("");

    inviteesIndex = 0;

    const refresh = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          updateInviteesCarousel(false);
        });
      });
    };

      const images = grid.querySelectorAll("img");
    const inviteeCards = grid.querySelectorAll(".card");

    inviteeCards.forEach(card => {
      card.addEventListener("click", (event) => {
        // Cards with open registration show their details (date, place,
        // places left, form) when pressed; the others open the poster.
        const signup = event.target.closest("[data-signup]") || (card.classList.contains("has-signup") ? card.querySelector("[data-signup]") : null);
        if (signup) {
          event.stopPropagation();
          if (inviteesMoved) { inviteesMoved = false; return; }
          const item = latestInvitees.find((row) => String(row.id) === signup.dataset.signup);
          if (item) window.McpEventSignup?.open(item);
          return;
        }
        if (inviteesMoved) {
          inviteesMoved = false;
          return;
        }

        openInviteeLightbox(
          card.dataset.foto || "",
          card.dataset.nombre || "",
          card.dataset.titulo || "",
          card.dataset.id || ""
        );
      });
    });

    images.forEach(img => {
      if (!img.complete) {
        img.addEventListener("load", refresh, { once: true });
      }
    });

    refresh();
    bindInviteesCarousel();
    openInviteeFromQueryParam();
  }

  /* -----------------------------------------
     CARGAR DATOS DINÁMICOS
  ----------------------------------------- */
      async function loadDynamicContent() {
    let data = {};

    let invitadas = Array.isArray(data.invitadas)
      ? data.invitadas
      : Array.isArray(data.Invitadas)
        ? data.Invitadas
        : Array.isArray(data.invites)
          ? data.invites
          : Array.isArray(data.Invites)
            ? data.Invites
            : [];

    let galeria = Array.isArray(data.galeria)
      ? data.galeria
      : Array.isArray(data.Galeria)
        ? data.Galeria
        : Array.isArray(data.gallery)
          ? data.gallery
          : Array.isArray(data.Gallery)
            ? data.Gallery
            : [];

    let eventos = [];
    let youtubeVideos = null;
    let bloqueosCalendario = [];

    const supabaseBrowserClient = getSupabaseBrowserClient();

    if (supabaseBrowserClient) {
      try {
        const [inviteesRequest, galleryRequest, eventsRequest, youtubeRequest, birthdaysRequest, blocksRequest] = await Promise.allSettled([
		          supabaseBrowserClient
		            .from("destacadas")
	            .select("*")
	            .eq("activa", true)
	            .order("orden", { ascending: true }),
          supabaseBrowserClient
            .from("galeria")
            .select("foto:foto_url,categoria,texto,orden,activa,portada")
            .eq("activa", true)
            .order("orden", { ascending: true }),
          supabaseBrowserClient
            .from("eventos")
            .select("*")
            .eq("activa", true)
            .order("orden", { ascending: true }),
          supabaseBrowserClient
            .from("youtube")
            .select("video_id,titulo,subtitulo,etiqueta,orden,activa")
            .eq("activa", true)
            .order("orden", { ascending: true }),
	          getTodayBirthdaysFromEdgeFunction(),
	          supabaseBrowserClient.from("calendario_bloqueos").select("*").eq("activa", true)
	        ]);

        const inviteesResult = inviteesRequest.status === "fulfilled" ? inviteesRequest.value : null;
        const galleryResult = galleryRequest.status === "fulfilled" ? galleryRequest.value : null;
        const eventsResult = eventsRequest.status === "fulfilled" ? eventsRequest.value : null;
        const youtubeResult = youtubeRequest.status === "fulfilled" ? youtubeRequest.value : null;
        const birthdaysResult = birthdaysRequest.status === "fulfilled" ? birthdaysRequest.value : null;
        const blocksResult = blocksRequest.status === "fulfilled" ? blocksRequest.value : null;
        if (blocksResult && !blocksResult.error && Array.isArray(blocksResult.data)) bloqueosCalendario = blocksResult.data;

		        if (inviteesResult && !inviteesResult.error && Array.isArray(inviteesResult.data)) {
		          hasSupabaseInviteesResponse = true;
		          invitadas = inviteesResult.data;
		        }

        if (galleryResult && !galleryResult.error && Array.isArray(galleryResult.data) && galleryResult.data.length) {
          galeria = galleryResult.data;
        }

        if (eventsResult && !eventsResult.error && Array.isArray(eventsResult.data)) {
          eventos = eventsResult.data;
        }

        if (youtubeResult && !youtubeResult.error && Array.isArray(youtubeResult.data)) {
          youtubeVideos = youtubeResult.data;
        }

        if (birthdaysResult?.ok && Array.isArray(birthdaysResult.cumpleanerasHoy)) {
          data.cumpleanerasHoy = birthdaysResult.cumpleanerasHoy;
          data.proximosCumpleanos = Array.isArray(birthdaysResult.proximosCumpleanos) ? birthdaysResult.proximosCumpleanos : [];
          window.MCPMeetings?.setBirthdays([...data.cumpleanerasHoy.map((p) => ({ ...p, dias: 0 })), ...data.proximosCumpleanos]);
        }

        [inviteesRequest, galleryRequest, eventsRequest, youtubeRequest, birthdaysRequest, blocksRequest].forEach((request) => {
          if (request.status === "rejected") {
            console.warn("Un servicio dinámico no respondió; se mantiene el contenido disponible.", request.reason);
          }
        });
      } catch (error) {
        console.error("Error cargando contenido desde Supabase:", error);
      }
    }

    renderInvitees(invitadas);
    renderGaleria(galeria);
    renderEvents(eventos);
    renderYoutubeVideos(youtubeVideos);
    renderContactCalendar({ ...data, eventos, bloqueos: bloqueosCalendario });
  }

  /* -----------------------------------------
     TABS GALERÍA
  ----------------------------------------- */
  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", function () {
      document.querySelector(".tab.active")?.classList.remove("active");
      tab.classList.add("active");

      document.querySelector(".gallery-row.active")?.classList.remove("active");
      const targetRow = document.getElementById(tab.dataset.target);
      targetRow?.classList.add("active");

      if (targetRow) {
        updateGalleryCategoryPagination();
        bindGalleryClicks();
      }
    });
  });

  /* -----------------------------------------
     REVEAL
  ----------------------------------------- */
  const revealElements = document.querySelectorAll(".reveal");

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.2 });

  revealElements.forEach(el => observer.observe(el));

  /* -----------------------------------------
     CERRAR CON ESC
  ----------------------------------------- */
    document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeMenu();
      if (joinModal?.classList.contains("open")) closeJoinModal();
      if (donateModal?.classList.contains("open")) closeDonateModal();
      if (visionModal?.classList.contains("open")) closeVisionModal();
      if (lightbox?.classList.contains("open")) lightbox.classList.remove("open");
      if (inviteeLightbox?.classList.contains("open")) inviteeLightbox.classList.remove("open");
    }
  });

  /* -----------------------------------------
     CALENDARIO CONTACTO
  ----------------------------------------- */
function renderContactCalendar(apiData = {}) {
  const todayText = document.getElementById("calendarTodayText");
  const activitiesList = document.getElementById("todayActivitiesList");
  let nextActivityList = document.getElementById("nextActivityList");
  const birthdaysList = document.getElementById("todayBirthdaysList");

  if (!todayText || !activitiesList || !birthdaysList) return;

  if (!nextActivityList) {
    const activitiesBlock = activitiesList.closest(".calendar-block");

    if (activitiesBlock && activitiesBlock.parentElement) {
      const nextBlock = document.createElement("div");
      nextBlock.className = "calendar-block";
      nextBlock.innerHTML = `
        <h4>Próxima actividad</h4>
        <div id="nextActivityList" class="calendar-list"></div>
      `;

      activitiesBlock.insertAdjacentElement("afterend", nextBlock);
      nextActivityList = nextBlock.querySelector("#nextActivityList");
    }
  }

  const now = new Date();
  const dayOfWeek = now.getDay();

  const monthYear = now.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  todayText.textContent = monthYear.charAt(0).toUpperCase() + monthYear.slice(1);
  const calWeekday = document.getElementById("calWeekday");
  const calDay = document.getElementById("calDay");
  if (calWeekday) calWeekday.textContent = now.toLocaleDateString("es-ES", { weekday: "long" }).toUpperCase();
  if (calDay) calDay.textContent = String(now.getDate());

  const rawEventos = Array.isArray(apiData.eventos)
    ? apiData.eventos
    : Array.isArray(apiData.Eventos)
      ? apiData.Eventos
      : [];

  const sourceActivities = rawEventos.map(item => ({
        id: item.id,
        title: getField(item, ["title", "titulo", "Titulo", "nombre", "Nombre"], "Actividad"),
        schedule: getField(item, ["schedule", "horario", "Horario", "fecha", "Fecha"], "Próximamente"),
        zona_horaria: item.zona_horaria || "",
        description: getField(item, ["description", "descripcion", "Descripcion", "detalle", "Detalle"], "")
      }));
  // Days without meetings: holidays (every meeting) or only some meetings (eventos), on loose days (dias)
  // or, for older rows, every day from fecha_inicio to fecha_fin.
  const blocks = (Array.isArray(apiData.bloqueos) ? apiData.bloqueos : []).filter(b => b && b.fecha_inicio && b.fecha_fin);
  // Local preview only (*.localhost, never on mcp930.org):
  // ?vista-bloqueo=2026-12-24,2026-12-28,Vacaciones de Navidad,Mensaje opcional
  if (/\.localhost$/.test(window.location.hostname)) {
    const vista = new URLSearchParams(window.location.search).get("vista-bloqueo");
    const [desde, hasta, titulo, mensaje] = String(vista || "").split(",").map(v => v.trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(desde || "") && /^\d{4}-\d{2}-\d{2}$/.test(hasta || "")) {
      blocks.push({ id: "vista-local", titulo: titulo || "Periodo bloqueado", mensaje: mensaje || null, fecha_inicio: desde, fecha_fin: hasta });
    }
    // ?vista-dias=2026-12-24;2026-12-25;2026-12-31&vista-reuniones=3&vista-titulo=Oración Vespertina
    const params = new URLSearchParams(window.location.search);
    const dias = String(params.get("vista-dias") || "").split(";").map(v => v.trim()).filter(v => /^\d{4}-\d{2}-\d{2}$/.test(v)).sort();
    if (dias.length) {
      const eventos = String(params.get("vista-reuniones") || "").split(";").map(v => v.trim()).filter(Boolean);
      blocks.push({ id: "vista-dias", titulo: params.get("vista-titulo") || "Días sin reunión", mensaje: params.get("vista-mensaje") || null, fecha_inicio: dias[0], fecha_fin: dias[dias.length - 1], dias, eventos: eventos.length ? eventos : null });
    }
  }
  const dayIso = d => d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  const coversDay = (b, key) => Array.isArray(b.dias) && b.dias.length ? b.dias.includes(key) : key >= b.fecha_inicio && key <= b.fecha_fin;
  const isGeneral = b => !(Array.isArray(b.eventos) && b.eventos.length);
  const blocksOn = d => { const key = dayIso(d); return blocks.filter(b => coversDay(b, key)); };
  // Every meeting cancelled that day (holidays).
  const isBlocked = d => blocksOn(d).some(isGeneral);
  // Is this activity cancelled that day (holidays, or only this meeting)?
  const isCancelled = (activity, d) => blocksOn(d).some(b => isGeneral(b) || b.eventos.some(id => String(id) === String(activity && activity.id)));
  const meetingNames = b => isGeneral(b) ? [] : sourceActivities.filter(a => b.eventos.some(id => String(id) === String(a.id))).map(a => a.title);

  // Month picker. It has no list of its own: tapping a day changes the
  // «Actividades de hoy» list below (one single list, no duplicates).
  const activitiesTitle = activitiesList.closest(".calendar-block")?.querySelector(".cal-block-title, h4");
  let renderTodayActivities = null; // set below, once the schedule helpers are ready
  // Notice written from the days and meetings when the message is empty (same text as the app's avisoAutomatico).
  const autoNotice = (lista, reuniones, titulo) => {
    const dias = Array.from(new Set((lista || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
    if (!dias.length) return "";
    const toDate = d => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8));
    const next = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000) === 1;
    const y = xs => xs.length > 1 ? xs.slice(0, -1).join(", ") + " y " + xs[xs.length - 1] : xs[0];
    const grupos = [];
    dias.forEach(d => { const g = grupos[grupos.length - 1]; if (g && g[0].slice(0, 7) === d.slice(0, 7)) g.push(d); else grupos.push([d]); });
    const textos = grupos.map(g => {
      const partes = [];
      for (let i = 0; i < g.length;) {
        let j = i; while (j + 1 < g.length && next(g[j], g[j + 1])) j++;
        if (j - i >= 2) partes.push("del " + +g[i].slice(8) + " al " + +g[j].slice(8)); else for (let k = i; k <= j; k++) partes.push(String(+g[k].slice(8)));
        i = j + 1;
      }
      return (partes[0].startsWith("del ") ? "" : "el ") + y(partes) + " de " + toDate(g[0]).toLocaleDateString("es-ES", { month: "long" });
    });
    const t = String(titulo || "").trim();
    const quien = !(reuniones && reuniones.length) ? "reuniones" : reuniones.length === 1 && t && String(reuniones[0]).trim().toLowerCase().startsWith(t.toLowerCase()) ? t : reuniones.map(r => String(r).trim()).join(" ni ");
    return "No tendremos " + quien + " " + textos.join(", ni ") + ".";
  };
  const blockItem = b => {
    const names = meetingNames(b);
    const kicker = isGeneral(b) ? "Sin reuniones" : (names.length > 1 ? "Reuniones canceladas" : "Reunión cancelada");
    // Don't repeat the meeting when the notice already carries its name («Oración Vespertina»).
    const title = String(b.titulo || "").trim().toLowerCase();
    const shown = names.length === 1 && (names[0].toLowerCase().startsWith(title) || title.startsWith(names[0].toLowerCase())) ? [] : names;
    return `
        <div class="calendar-item calendar-period-block">
          <div class="calendar-item-copy">
            <div class="calendar-item-desc" style="display:block"><span style="font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:11px;color:#a44840">${escapeHtml(kicker)}</span>${shown.length ? '<span style="font-weight:600"> · ' + escapeHtml(shown.join(", ")) + "</span>" : ""}</div>
            <div class="calendar-item-title">${escapeHtml(b.titulo)}</div>
            <div class="mcp-block-note"><span class="mcp-block-note-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="#a44840"><path d="M12 3C6.5 3 2 6.8 2 11.5c0 2.4 1.2 4.6 3.1 6.1L4.4 21l3.9-2c1.2.4 2.4.6 3.7.6 5.5 0 10-3.8 10-8.5S17.5 3 12 3zm-4.5 9.7a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4zm4.5 0a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4zm4.5 0a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4z"/></svg></span><div><span class="mcp-block-note-label">Aviso</span><p>${escapeHtml(String(b.mensaje || "").trim() || autoNotice(b.dias || [], isGeneral(b) ? [] : meetingNames(b), b.titulo) || "Ese día no hay reuniones.")}</p></div></div>
          </div>
        </div>`;
  };
  const calendarCard = document.getElementById("calendarCard");
  if (calendarCard && !document.getElementById("mcpDateCalendar")) {
    const chooser = document.createElement("section"); chooser.id = "mcpDateCalendar"; chooser.className = "mcp-date-calendar";
    chooser.setAttribute("aria-label", "Elegir un día del calendario");
    chooser.innerHTML = '<div class="mcp-date-head"><button type="button" data-month-step="-1" aria-label="Mes anterior">‹</button><strong data-month-label aria-live="polite"></strong><button type="button" data-month-step="1" aria-label="Mes siguiente">›</button></div><div class="mcp-date-week" aria-hidden="true"><span>Lu</span><span>Ma</span><span>Mi</span><span>Ju</span><span>Vi</span><span>Sá</span><span>Do</span></div><div class="mcp-date-grid" role="grid"></div>';
    const head = calendarCard.querySelector(".calendar-head");
    if (head) head.insertAdjacentElement("afterend", chooser); else calendarCard.insertBefore(chooser, calendarCard.firstChild);
    const monthLabel = chooser.querySelector("[data-month-label]"), grid = chooser.querySelector(".mcp-date-grid");
    const todayKey = dayIso(now);
    let month = new Date(now.getFullYear(), now.getMonth(), 1), picked = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const escCal = value => escapeHtml(String(value || ""));
    // Spanish style: only the first letter in capitals («Diciembre de 2026»).
    const firstUpper = text => text.charAt(0).toUpperCase() + text.slice(1);
    const eventOf = a => ({ titulo: a.title, horario: a.schedule, zona_horaria: a.zona_horaria });
    function paintSelectedDay() {
      const key = dayIso(picked);
      if (key === todayKey) {
        if (activitiesTitle) activitiesTitle.textContent = "Actividades de hoy";
        if (renderTodayActivities) renderTodayActivities();
        return;
      }
      if (activitiesTitle) activitiesTitle.textContent = "Actividades del " + picked.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
      const pickedBlocks = blocksOn(picked);
      const blocksHtml = pickedBlocks.map(blockItem).join("");
      if (isBlocked(picked)) { activitiesList.innerHTML = blocksHtml; return; }
      const S = window.MCPSchedule, rows = [];
      if (S) sourceActivities.filter(a => !isCancelled(a, picked)).forEach(a => {
        S.occurrences(eventOf(a), new Date(picked.getFullYear(), picked.getMonth(), picked.getDate()), 1)
          .filter(d => dayIso(d) === key)
          .forEach(d => rows.push({ at: d, html: '<div class="calendar-item"><span class="calendar-item-time">' + escCal(S.formatTime(d)) + '</span><div class="calendar-item-copy"><div class="calendar-item-title">' + escCal(a.title) + '</div><div class="calendar-item-desc">' + escCal([String(S.localScheduleLabel(eventOf(a), d) || a.schedule).split("·")[0].trim(), a.description].filter(Boolean).join(" · ")) + '</div></div></div>' }));
      });
      rows.sort((x, y) => x.at - y.at);
      activitiesList.innerHTML = blocksHtml + (rows.map(r => r.html).join("") || (blocksHtml ? "" : '<div class="calendar-empty">No hay actividades programadas para este día.</div>'));
    }
    function paintDateCalendar() {
      monthLabel.textContent = firstUpper(month.toLocaleDateString("es-ES", { month:"long", year:"numeric" }));
      const offset = (month.getDay()+6)%7, count = new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
      grid.innerHTML = Array.from({length:offset},()=>'<span aria-hidden="true"></span>').join("") + Array.from({length:count},(_,i)=>{
        const d = new Date(month.getFullYear(),month.getMonth(),i+1), key = dayIso(d);
        const block = isBlocked(d);
        const hasEvent = !block && sourceActivities.some(a => !isCancelled(a, d) && window.MCPSchedule && window.MCPSchedule.occurrences(eventOf(a), d, 1).some(x => dayIso(x)===key));
        const partial = !block && blocksOn(d).length > 0;
        return '<button type="button" role="gridcell" aria-label="'+escCal(d.toLocaleDateString("es-ES",{dateStyle:"full"})+(block?", sin reuniones":"")+(partial?", alguna reunión cancelada":"")+(hasEvent?", con actividad":""))+'" aria-pressed="'+(key===dayIso(picked))+'" class="mcp-date-day'+(key===dayIso(picked)?' is-selected':'')+(key===todayKey?' is-today':'')+(hasEvent?' has-event':'')+(block?' is-blocked':'')+(partial?' is-partial':'')+'" data-date="'+key+'">'+(i+1)+'</button>';
      }).join("");
    }
    chooser.addEventListener("click", e=>{ const step=e.target.closest("[data-month-step]"); if(step){month.setMonth(month.getMonth()+Number(step.dataset.monthStep));paintDateCalendar();return;} const day=e.target.closest("[data-date]");if(day){picked=new Date(day.dataset.date+"T12:00:00");month=new Date(picked.getFullYear(),picked.getMonth(),1);paintDateCalendar();paintSelectedDay();} });
    paintDateCalendar();
  }

  // Converts each schedule (written in its own time zone) to the visitor's
  // local time, so summer/winter time changes are always correct.
  if (window.MCPSchedule) {
    const S = window.MCPSchedule;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    const planned = sourceActivities.map(item => {
      const event = { titulo: item.title, horario: item.schedule, zona_horaria: item.zona_horaria };
      // Long enough to find the next meeting after a blocked period of several weeks.
      const occurrences = S.occurrences(event, startOfToday, 60).filter(d => !isCancelled(item, d));
      const localLabel = S.localScheduleLabel(event, now);
      return {
        title: item.title,
        description: [String(localLabel || item.schedule).split("·")[0].trim(), item.description].filter(Boolean).join(" · "),
        occurrences
      };
    });

    const calendarItem = (label, item) => `
        <div class="calendar-item">
          <span class="calendar-item-time">${escapeHtml(label)}</span>
          <div class="calendar-item-copy">
            <div class="calendar-item-title">${escapeHtml(item.title)}</div>
            <div class="calendar-item-desc">${escapeHtml(item.description)}</div>
          </div>
        </div>`;

    const today = planned
      .map(item => ({ item, at: item.occurrences.find(d => d >= startOfToday && d < startOfTomorrow) }))
      .filter(x => x.at)
      .sort((a, b) => a.at - b.at);

    const upcoming = planned
      .map(item => ({ item, at: item.occurrences.find(d => d >= startOfTomorrow) }))
      .filter(x => x.at)
      .sort((a, b) => a.at - b.at);

    renderTodayActivities = () => {
      // Cancelled meetings are already left out of «today»; their notice goes first.
      const todayBlocks = blocksOn(now).map(blockItem).join("");
      if (todayBlocks) {
        activitiesList.innerHTML = todayBlocks + today.map(x => calendarItem(S.formatTime(x.at), x.item)).join("");
      } else if (today.length) {
        activitiesList.innerHTML = today.map(x => calendarItem(S.formatTime(x.at), x.item)).join("");
      } else if (upcoming.length) {
        activitiesList.innerHTML = '<div class="calendar-empty">Hoy no hay reuniones programadas.</div>';
      } else {
        activitiesList.innerHTML = '<div class="calendar-empty">No hay actividades programadas para hoy.</div>';
      }
    };
    renderTodayActivities();

    if (nextActivityList) {
      const next = upcoming[0];
      nextActivityList.innerHTML = next
        ? calendarItem(`${S.dayName(next.at).slice(0, 3)}\n${S.formatTime(next.at)}`, next.item)
        : '<div class="calendar-empty">No hay próximas actividades programadas.</div>';
    }

    renderTodayBirthdays();
    return;
  }

  const dayMap = {
    domingo: 0,
    domingos: 0,
    lunes: 1,
    martes: 2,
    miercoles: 3,
    miércoles: 3,
    jueves: 4,
    viernes: 5,
    sabado: 6,
    sábado: 6,
    sabados: 6,
    sábados: 6
  };

  function normalizeScheduleText(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function parseEventDays(scheduleText) {
    const normalized = normalizeScheduleText(scheduleText);

    if (!normalized) return [];

    if (normalized.includes("lunes a viernes")) {
      return [1, 2, 3, 4, 5];
    }

    const matches = Object.entries(dayMap)
      .filter(([label]) => normalized.includes(label))
      .map(([, value]) => value);

    return [...new Set(matches)];
  }

  function extractEventTime(scheduleText) {
    const value = String(scheduleText || "");
    const europeanHourMatch = value.match(/\b([01]?\d|2[0-3])h(?:([0-5]\d))?\b/i);
    if (europeanHourMatch) {
      return `${Number(europeanHourMatch[1])}h${europeanHourMatch[2] || ""}`;
    }

    const match = value.match(/(\d{1,2}:\d{2}\s?(?:AM|PM|am|pm)?)/);
    return match ? match[1].replace(/\s+/g, " ").trim() : "Próximamente";
  }

  function getEventTimeMinutes(scheduleText) {
    const value = String(scheduleText || "");
    const europeanHourMatch = value.match(/\b([01]?\d|2[0-3])h(?:([0-5]\d))?\b/i);
    if (europeanHourMatch) {
      return Number(europeanHourMatch[1]) * 60 + Number(europeanHourMatch[2] || 0);
    }

    const timeMatch = value.match(/\b(\d{1,2}):(\d{2})\s*(AM|PM)?\b/i);
    if (!timeMatch) return Number.MAX_SAFE_INTEGER;

    let hour = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);
    const meridiem = String(timeMatch[3] || "").toUpperCase();

    if (meridiem === "AM" && hour === 12) hour = 0;
    if (meridiem === "PM" && hour < 12) hour += 12;

    return hour * 60 + minutes;
  }

  function getNextActivity(itemDays = []) {
    if (!itemDays.length) return null;

    const sortedDays = [...itemDays].sort((a, b) => a - b);
    const sameOrNextDay = sortedDays.find(day => day >= dayOfWeek);
    const nextDay = sameOrNextDay != null ? sameOrNextDay : sortedDays[0];
    const distance = nextDay >= dayOfWeek
      ? nextDay - dayOfWeek
      : 7 - dayOfWeek + nextDay;

    return { nextDay, distance };
  }

  function getDayLabel(dayNumber) {
    const labels = [
      "Domingo",
      "Lunes",
      "Martes",
      "Miércoles",
      "Jueves",
      "Viernes",
      "Sábado"
    ];

    return labels[dayNumber] || "Próximamente";
  }

  const normalizedActivities = sourceActivities.map(item => {
    const schedule = item.schedule || "";
    const days = parseEventDays(schedule);
    const nextInfo = getNextActivity(days);

    return {
      title: item.title,
      schedule,
      time: extractEventTime(schedule),
      timeMinutes: getEventTimeMinutes(schedule),
      description: schedule
        ? `${schedule}${item.description ? ` · ${item.description}` : ""}`
        : (item.description || "Actividad de Mujeres con Propósito."),
      days,
      nextInfo
    };
  });

  const todayActivities = normalizedActivities.filter(item => item.days.includes(dayOfWeek));

  const upcomingActivities = normalizedActivities
    .filter(item => item.nextInfo)
    .filter(item => !item.days.includes(dayOfWeek))
    .sort((a, b) => {
      if (a.nextInfo.distance !== b.nextInfo.distance) {
        return a.nextInfo.distance - b.nextInfo.distance;
      }
      return a.timeMinutes - b.timeMinutes;
    });

  const nextActivity = upcomingActivities[0] || null;

  const hasAnyActivity = normalizedActivities.length > 0;
  const todayContent = todayActivities.length
    ? todayActivities.map(item => `
        <div class="calendar-item">
          <span class="calendar-item-time">${escapeHtml(item.time)}</span>
          <div class="calendar-item-title">${escapeHtml(item.title)}</div>
          <div class="calendar-item-desc">${escapeHtml(item.description)}</div>
        </div>
      `).join("")
    : hasAnyActivity
      ? normalizedActivities.map(item => `
          <div class="calendar-item">
            <span class="calendar-item-time">${escapeHtml(item.time)}</span>
            <div class="calendar-item-title">${escapeHtml(item.title)}</div>
            <div class="calendar-item-desc">${escapeHtml(item.description)}</div>
          </div>
        `).join("")
      : '<div class="calendar-empty">No hay actividades programadas para hoy.</div>';

  activitiesList.innerHTML = todayActivities.length
    ? todayContent
    : hasAnyActivity
      ? `<div class="calendar-note">No hay actividades programadas para hoy, pero aquí están las próximas sesiones disponibles:</div>${todayContent}`
      : todayContent;

  if (nextActivityList) {
    nextActivityList.innerHTML = nextActivity
      ? `
          <div class="calendar-item">
            <span class="calendar-item-time">${escapeHtml(getDayLabel(nextActivity.nextInfo.nextDay))} · ${escapeHtml(nextActivity.time)}</span>
            <div class="calendar-item-title">${escapeHtml(nextActivity.title)}</div>
            <div class="calendar-item-desc">${escapeHtml(nextActivity.description)}</div>
          </div>
        `
      : '<div class="calendar-empty">No hay próximas actividades programadas.</div>';
  }

  renderTodayBirthdays();

  function renderTodayBirthdays() {
  const todayBirthdays = Array.isArray(apiData.cumpleanerasHoy)
    ? apiData.cumpleanerasHoy
    : [];

  birthdaysList.innerHTML = todayBirthdays.length
    ? todayBirthdays.map(person => `
        <div class="calendar-item calendar-item-birthday">
          <span class="calendar-item-time" aria-hidden="true">🎂</span>
          <div class="calendar-item-copy">
          <div class="calendar-item-title">${escapeHtml(person.nombreCompleto || "Cumpleañera")}</div>
          <div class="calendar-item-desc">¡Hoy está de cumpleaños!</div>
          </div>
        </div>
      `).join("")
    : '<div class="calendar-empty">No hay cumpleaños registrados para hoy.</div>';

  // Upcoming birthdays (next 7 days), same as the app's "Esta semana".
  const upcomingBlock = document.getElementById("upcomingBirthdaysBlock");
  const upcomingList = document.getElementById("upcomingBirthdaysList");
  const upcoming = Array.isArray(apiData.proximosCumpleanos) ? apiData.proximosCumpleanos : [];
  if (upcomingBlock && upcomingList) {
    upcomingBlock.hidden = upcoming.length === 0;
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    upcomingList.innerHTML = upcoming.map((person) => {
      const md = String(person.fecha || "").slice(-5).split("-");
      const label = md.length === 2 ? `${Number(md[1])} ${months[Number(md[0]) - 1] || ""}`.toUpperCase() : "PRONTO";
      const when = person.dias === 1 ? "Mañana" : `En ${person.dias} días`;
      return `
        <div class="calendar-item calendar-item-birthday">
          <span class="calendar-item-time calendar-item-date">${escapeHtml(label)}</span>
          <div class="calendar-item-copy">
            <div class="calendar-item-title">${escapeHtml(person.nombreCompleto || "Cumpleañera")}</div>
            <div class="calendar-item-desc">${escapeHtml(when)}</div>
          </div>
        </div>`;
    }).join("");
  }
  }
}

  /* -----------------------------------------
     INIT
  ----------------------------------------- */

    window.addEventListener("resize", () => {
    if (window.innerWidth > 850) {
      closeMenu();
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        bindGalleryClicks();
      });

      inviteesIndex = 0;
      if (eventsTrack) {
        eventsTrack.scrollLeft = 0;
        eventsTrack.style.transform = "none";
        eventsTrack.style.transition = "none";
      }
      eventsIndex = 0;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          updateInviteesCarousel(false);
          updateEventsCarousel(false);
        });
      });
    });
  });

  /* -----------------------------------------
     ADMIN SIMPLE: SUBIR FOTOS Y EVENTOS A SUPABASE
  ----------------------------------------- */
  window.mcpUploadDestacada = async function ({ file, nombre, titulo, orden }) {
    const fotoUrl = await uploadImageToSupabaseBucket(file, "mcp930-images", "destacadas");
    const client = getAdminSupabaseClient();
    const { error } = await client.from("destacadas").insert({
      foto_url: fotoUrl,
      nombre,
      titulo,
      orden: Number(orden || 1),
      activa: true
    });
    if (error) throw error;
    return fotoUrl;
  };

  window.mcpUploadGaleria = async function ({ file, categoria, texto, orden, portada }) {
    const fotoUrl = await uploadImageToSupabaseBucket(file, "mcp930-images", "galeria");
    const client = getAdminSupabaseClient();
    if (portada) {
      await client.from("galeria").update({ portada: false }).eq("categoria", categoria).eq("texto", texto);
    }
    const { error } = await client.from("galeria").insert({
      foto_url: fotoUrl,
      categoria,
      texto,
      orden: Number(orden || 1),
      activa: true,
      portada: !!portada
    });
    if (error) throw error;
    return fotoUrl;
  };

  // Time zones offered for events; the push-notification function uses them to
  // know when a recurring meeting actually starts.
  const MCP_EVENT_TIMEZONES = window.MCP_EVENT_TIMEZONES = [
    ["Europe/Luxembourg", "Europa — Luxemburgo / Bélgica / París / Madrid (CET)"],
    ["Europe/London", "Europa — Londres / Lisboa"],
    ["America/New_York", "EE.UU. — Este (Nueva York, Miami)"],
    ["America/Chicago", "EE.UU. — Centro (Chicago, Houston)"],
    ["America/Denver", "EE.UU. — Montaña (Denver)"],
    ["America/Los_Angeles", "EE.UU. — Pacífico (Los Ángeles)"],
    ["America/Santo_Domingo", "República Dominicana / Puerto Rico"]
  ];

  window.mcpSaveEvento = async function ({ icono, titulo, horario, link, orden, activa, zona_horaria, notificar, comunidad }) {
    const client = getAdminSupabaseClient();
    const { error } = await client.from("eventos").insert({
      icono: icono || "✦",
      titulo,
      horario,
      link,
      orden: Number(orden || 1),
      activa: activa !== false,
      zona_horaria: zona_horaria || "Europe/Luxembourg",
      notificar: notificar !== false,
      comunidad: comunidad || null
    });
    if (error) throw error;
    return true;
  };

  function extractYouTubeVideoId(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (/^[\w-]{11}$/.test(raw)) return raw;

    try {
      const url = new URL(raw);
      if (url.hostname.includes("youtu.be")) {
        return url.pathname.replace(/^\//, "").split("/")[0] || "";
      }
      if (url.searchParams.get("v")) return url.searchParams.get("v");
      const match = url.pathname.match(/\/(embed|shorts)\/([\w-]{11})/);
      if (match) return match[2];
    } catch (_) {
      // no es una URL válida; seguimos con el fallback de abajo
    }

    const fallbackMatch = raw.match(/[\w-]{11}/);
    return fallbackMatch ? fallbackMatch[0] : "";
  }

  window.mcpSaveYoutube = async function ({ link, titulo, subtitulo, etiqueta, orden }) {
    const videoId = extractYouTubeVideoId(link);
    if (!videoId) throw new Error("No se pudo reconocer el link o ID de YouTube.");

    const client = getAdminSupabaseClient();
    const { error } = await client.from("youtube").insert({
      video_id: videoId,
      titulo,
      subtitulo: subtitulo || "",
      etiqueta: etiqueta || "Conferencia",
      orden: Number(orden || 1),
      activa: true
    });
    if (error) throw error;
    return true;
  };

    /* -----------------------------------------
     ADMIN PANEL UI SUPABASE
  ----------------------------------------- */
  const adminLoginBtn = document.getElementById("adminLoginBtn");
	  const adminAccessEmail = document.getElementById("adminAccessEmail");
	  const adminAccessCode = document.getElementById("adminAccessCode");
	  const adminLoginMsg = document.getElementById("adminLoginMsg");
	  const adminLoginCard = document.getElementById("adminLoginCard");
	  const adminDashboard = document.getElementById("adminDashboard");
	  const adminCancelBtn = document.getElementById("adminCancelBtn");
	  const adminLogoutBtn = document.getElementById("adminLogoutBtn");
	  const adminForgotPasswordBtn = document.getElementById("adminForgotPasswordBtn");
	  const adminUsePasskeyBtn = document.getElementById("adminUsePasskeyBtn");
	  const adminEnrollPasskeyBtn = document.getElementById("adminEnrollPasskeyBtn");
	  const adminLoginAppleBtn = document.getElementById("adminLoginApple");
	  const adminLoginGoogleBtn = document.getElementById("adminLoginGoogle");
	  const adminRolesList = document.getElementById("adminRolesList");
	  const adminRefreshRoles = document.getElementById("adminRefreshRoles");
	  const adminInviteUserForm = document.getElementById("adminInviteUserForm");
	  const adminInviteEmail = document.getElementById("adminInviteEmail");
	  if (adminInviteUserForm) wirePermissionCheckboxGroup(adminInviteUserForm);
	  const adminCurrentEmailForm = document.getElementById("adminCurrentEmailForm");
	  const adminCurrentEmail = document.getElementById("adminCurrentEmail");

	  function showAdminMsg(el, text, ok = true, progress = false) {
	    if (!el) return;
	    el.style.display = "block";
	    el.className = `form-message ${ok ? "ok" : "err"}${progress ? " is-progress" : ""}`;
	    el.textContent = text;
	  }

	  function getResetPasswordRedirectUrl() {
	    const basePath = window.location.pathname.replace(/[^/]*$/, "reset-password.html");
	    return `${window.location.origin}${basePath}`;
	  }

	  function getAdminSupabaseClient() {
	    const client = getSupabaseBrowserClient();
	    if (!client) throw new Error("Supabase JS no está cargado o configurado.");
	    return client;
	  }

	  async function fetchAdminRows(table) {
	    const client = getAdminSupabaseClient();
	    let query = client
	      .from(table)
	      .select("*")
	      .order("orden", { ascending: true });

	    const { data, error } = await query;

	    if (error) throw error;
	    return Array.isArray(data) ? data : [];
	  }

	  async function updateAdminRow(table, id, values) {
	    const client = getAdminSupabaseClient();
	    const { data, error } = await client
	      .from(table)
	      .update(values)
	      .eq("id", id)
	      .select("id")
	      .maybeSingle();
	    if (error) throw error;
	    if (!data) {
	      throw new Error(`No se actualizó ${table}. Revisa permisos de update en Supabase o que el registro exista.`);
	    }
	  }

	  async function deleteAdminRow(table, id) {
	    const client = getAdminSupabaseClient();
	    const { error } = await client.from(table).delete().eq("id", id);
	    if (error) throw error;
	  }

	  function adminAuditLine(row) {
	    const at = row?.modificado_at || row?.creado_at;
	    if (!at) return "";
	    const who = row.modificado_at ? row.modificado_por_nombre : row.creado_por_nombre;
	    const when = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(at)).replace(".", "");
	    return `<small class="admin-item-audit">${row.modificado_at ? "Modificado" : "Agregado"} ${escapeHtml(when)}${who ? ` · ${escapeHtml(who)}` : ""}</small>`;
	  }

	  function renderAdminList(containerId, rows, type) {
	    const container = document.getElementById(containerId);
	    if (!container) return;

	    if (!rows.length) {
	      container.innerHTML = `<div class="admin-empty">No hay contenido guardado todavía.</div>`;
	      return;
	    }

	    container.innerHTML = rows.map((row) => {
	      const title = type === "galeria"
	        ? (row.texto || row.categoria || "Foto de galería")
	        : (row.titulo || row.nombre || "Contenido");
	      const subtitle = type === "eventos"
	        ? formatScheduleForAdmin(row.horario || "")
	        : type === "destacadas"
	          ? row.nombre || ""
	          : type === "youtube"
	            ? row.subtitulo || row.etiqueta || ""
	            : row.categoria || "";
	      const image = type === "youtube"
	        ? `<img src="https://img.youtube.com/vi/${escapeHtml(row.video_id)}/hqdefault.jpg" alt="${escapeHtml(title)}" loading="lazy">`
	        : row.foto_url
	          ? `<img src="${escapeHtml(row.foto_url)}" alt="${escapeHtml(title)}" loading="lazy">`
	            : isImageUrl(row.icono)
            ? `<img src="${escapeHtml(row.icono)}" alt="${escapeHtml(title)}" loading="lazy">`
	            : String(row.icono || "").startsWith("ion:")
	              ? `<span class="admin-item-icon"><i class="fa-solid ${platformEventIconClass(row.icono)}" aria-hidden="true"></i></span>`
            : `<span class="admin-item-icon">${escapeHtml(row.icono || "✦")}</span>`;

	      return `
	        <div class="admin-content-item" data-admin-type="${type}" data-admin-id="${escapeHtml(row.id)}">
	          <span class="admin-drag-handle" aria-hidden="true">⠿</span>
	          <div class="admin-item-media${row.activa !== false ? "" : " is-hidden"}">${image}<button type="button" class="admin-eye${row.activa !== false ? "" : " is-off"}" data-admin-action="toggle" aria-pressed="${row.activa !== false ? "true" : "false"}" aria-label="${row.activa !== false ? "Visible en la web y la app. Toca para ocultar" : "Oculto. Toca para mostrar"}" title="${row.activa !== false ? "Visible en la web y la app" : "Oculto"}">${row.activa !== false ? ADMIN_ICON_EYE : ADMIN_ICON_EYE_OFF}</button></div>
	          <div class="admin-item-body">
	            <strong>${escapeHtml(title)}</strong>
	            <span>${escapeHtml(subtitle)}</span>
	            <small>Orden ${escapeHtml(row.orden || 1)}</small>${adminAuditLine(row)}
	          </div>
	          <div class="admin-item-actions">
	            <button type="button" data-admin-action="edit">Editar</button>
	            <button type="button" data-admin-action="delete" class="danger">Borrar</button>
	          </div>
	        </div>
	      `;
	    }).join("");
	  }

	  const ADMIN_ICON_EDIT = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
	  const ADMIN_ICON_EYE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
	  const ADMIN_ICON_EYE_OFF = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a20.3 20.3 0 0 1 5.06-5.94M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a20.3 20.3 0 0 1-3.22 4.44M14.12 14.12a3 3 0 1 1-4.24-4.24"></path><path d="M1 1l22 22"></path></svg>';
	  const ADMIN_ICON_TRASH = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>';

	  function renderYoutubeAdminList(containerId, rows) {
	    const container = document.getElementById(containerId);
	    if (!container) return;

	    if (!rows.length) {
	      container.innerHTML = `<div class="admin-empty">No hay contenido guardado todavía.</div>`;
	      return;
	    }

	    container.innerHTML = rows.map((row) => {
	      const title = row.titulo || "Video";
	      const subtitle = row.subtitulo || "";
	      const etiqueta = row.etiqueta || "Conferencia";
	      const isVisible = row.activa !== false;

	      return `
	        <div class="admin-content-item" data-admin-type="youtube" data-admin-id="${escapeHtml(row.id)}">
	          <span class="admin-drag-handle" aria-hidden="true">⠿</span>
	          <span class="admin-item-order-badge">#${escapeHtml(row.orden || 1)}</span>
	          <div class="admin-item-media${isVisible ? "" : " is-hidden"}">
	            <img src="https://img.youtube.com/vi/${escapeHtml(row.video_id)}/hqdefault.jpg" alt="${escapeHtml(title)}" loading="lazy">
	            <button type="button" class="admin-eye${isVisible ? "" : " is-off"}" data-admin-action="toggle" aria-pressed="${isVisible ? "true" : "false"}" aria-label="${isVisible ? "Visible en la web y la app. Toca para ocultar" : "Oculto. Toca para mostrar"}" title="${isVisible ? "Visible en la web y la app" : "Oculto"}">${isVisible ? ADMIN_ICON_EYE : ADMIN_ICON_EYE_OFF}</button>
	          </div>
	          <div class="admin-item-body">
	            <div class="admin-item-tagrow">
	              <span class="admin-yt-tag-pill">${escapeHtml(etiqueta)}</span>
	              <span class="admin-item-status-dot ${isVisible ? "is-visible" : ""}"></span>
	              <span class="admin-item-status-text">${isVisible ? "Visible" : "Oculto"}</span>
	            </div>
	            <strong>${escapeHtml(title)}</strong>
	            <span>${escapeHtml(subtitle)}</span>${adminAuditLine(row)}
	          </div>
	          <div class="admin-item-actions">
	            <button type="button" data-admin-action="edit" title="Editar" aria-label="Editar">${ADMIN_ICON_EDIT}</button>
	            <button type="button" data-admin-action="delete" class="danger" title="Borrar" aria-label="Borrar">${ADMIN_ICON_TRASH}</button>
	          </div>
	        </div>
	      `;
	    }).join("");
	  }

	  const galleryCommunityLabels = {
	    usa: "Estados Unidos",
	    rd: "República Dominicana",
	    eu: "Europa"
	  };

	  function getGalleryCommunityLabel(value) {
	    const key = getGalleryRegionKey(value) || String(value || "").trim();
	    return galleryCommunityLabels[key] || value || "Sin comunidad";
	  }

	  function renderAdminGalleryGroups(rows) {
	    const container = document.getElementById("adminGaleriaList");
	    if (!container) return;

	    if (!rows.length) {
	      container.innerHTML = `<div class="admin-empty">No hay contenido guardado todavía.</div>`;
	      return;
	    }

	    const communities = new Map();
	    rows.forEach((row) => {
	      const communityKey = getGalleryRegionKey(row.categoria) || "sin-comunidad";
	      const communityLabel = getGalleryCommunityLabel(row.categoria);
	      const eventTitle = String(row.texto || "Sin categoría").trim() || "Sin categoría";
	      const eventKey = normalizeGalleryText(eventTitle) || "sin-categoria";

	      if (!communities.has(communityKey)) {
	        communities.set(communityKey, {
	          label: communityLabel,
	          events: new Map()
	        });
	      }

	      const community = communities.get(communityKey);
	      if (!community.events.has(eventKey)) {
	        community.events.set(eventKey, {
	          title: eventTitle,
	          rows: []
	        });
	      }

	      community.events.get(eventKey).rows.push(row);
	    });

	    const communityOrder = ["usa", "rd", "eu", "sin-comunidad"];
	    const sortedCommunities = Array.from(communities.entries())
	      .sort((a, b) => communityOrder.indexOf(a[0]) - communityOrder.indexOf(b[0]));

	    container.innerHTML = sortedCommunities.map(([communityKey, community]) => {
	      const events = Array.from(community.events.values())
	        .sort((a, b) => {
	          const orderA = Math.min(...a.rows.map(row => Number(row.orden || 1)));
	          const orderB = Math.min(...b.rows.map(row => Number(row.orden || 1)));
	          return orderA - orderB;
	        });

	      const eventMarkup = events.map((eventGroup, eventIndex) => {
	        const eventKey = normalizeGalleryText(eventGroup.title) || "sin-categoria";
	        const rowsMarkup = eventGroup.rows
	          .sort((a, b) => Number(a.orden || 1) - Number(b.orden || 1))
	          .map((row) => {
	            const title = row.texto || "Foto de galería";
	            const image = row.foto_url
	              ? `<img src="${escapeHtml(row.foto_url)}" alt="${escapeHtml(title)}" loading="lazy">`
	              : `<span class="admin-item-icon">✦</span>`;

            return `
	              <div class="admin-content-item" data-admin-type="galeria" data-admin-id="${escapeHtml(row.id)}">
	                <span class="admin-drag-handle" aria-hidden="true">⠿</span>
	                <div class="admin-item-media${row.activa !== false ? "" : " is-hidden"}">${image}<button type="button" class="admin-eye${row.activa !== false ? "" : " is-off"}" data-admin-action="toggle" aria-pressed="${row.activa !== false ? "true" : "false"}" aria-label="${row.activa !== false ? "Visible en la web y la app. Toca para ocultar" : "Oculto. Toca para mostrar"}" title="${row.activa !== false ? "Visible en la web y la app" : "Oculto"}">${row.activa !== false ? ADMIN_ICON_EYE : ADMIN_ICON_EYE_OFF}</button></div>
	                <div class="admin-item-body">
	                  <strong>${escapeHtml(title)}</strong>
	                  <span>${escapeHtml(community.label)}</span>
	                  <small>Orden ${escapeHtml(row.orden || 1)}${row.portada ? ' · <span class="admin-portada-badge">★ Portada</span>' : ""}</small>${adminAuditLine(row)}
	                </div>
	                <div class="admin-item-actions">
	                  <button type="button" data-admin-action="edit">Editar</button>
	                  <button type="button" data-admin-action="portada" class="${row.portada ? "is-portada" : ""}">${row.portada ? "★ Portada" : "Marcar portada"}</button>
	                  <button type="button" data-admin-action="delete" class="danger">Borrar</button>
	                </div>
	              </div>
	            `;
	          }).join("");

	        return `
	          <details class="admin-gallery-event" data-gallery-event-key="${escapeHtml(eventKey)}" ${eventIndex === 0 ? "open" : ""}>
	            <summary>
	              <span class="admin-drag-handle" aria-hidden="true">⠿</span>
	              <span>${escapeHtml(eventGroup.title)}</span>
	              <small>${eventGroup.rows.length} ${eventGroup.rows.length === 1 ? "foto" : "fotos"}</small>
	            </summary>
	            <div class="admin-gallery-event-items">${rowsMarkup}</div>
	          </details>
	        `;
	      }).join("");

	      return `
	        <details class="admin-gallery-community" data-gallery-community="${escapeHtml(communityKey)}" open>
	          <summary>
	            <span>${escapeHtml(community.label)}</span>
	            <small>${events.length} ${events.length === 1 ? "categoría" : "categorías"}</small>
	          </summary>
	          <div class="admin-gallery-community-events">${eventMarkup}</div>
	        </details>
	      `;
	    }).join("");
	  }

	  function populateAdminGalleryEventOptions(rows = adminContentCache.galeria || []) {
	    const communitySelect = document.getElementById("adminGaleriaCategoria");
	    const eventSelect = document.getElementById("adminGaleriaEventoSelect");
	    if (!communitySelect || !eventSelect) return;

	    const selectedCommunity = communitySelect.value || "usa";
	    const uniqueEvents = new Map();

	    rows.forEach((row) => {
	      const communityKey = getGalleryRegionKey(row.categoria);
	      const eventTitle = String(row.texto || "").trim();
	      const eventKey = normalizeGalleryText(eventTitle);
	      if (communityKey !== selectedCommunity || !eventTitle || uniqueEvents.has(eventKey)) return;
	      uniqueEvents.set(eventKey, eventTitle);
	    });

	    eventSelect.innerHTML = `
	      <option value="">Nueva categoría</option>
	      ${Array.from(uniqueEvents.values()).sort((a, b) => a.localeCompare(b)).map((title) => `
	        <option value="${escapeHtml(title)}">${escapeHtml(title)}</option>
	      `).join("")}
	    `;
	  }

	  function getCanonicalGalleryEventTitle(community, eventTitle) {
	    const normalizedTitle = normalizeGalleryText(eventTitle);
	    if (!normalizedTitle) return "";

	    const existing = (adminContentCache.galeria || []).find((row) =>
	      getGalleryRegionKey(row.categoria) === community &&
	      normalizeGalleryText(row.texto) === normalizedTitle
	    );

	    return existing?.texto || String(eventTitle || "").trim();
	  }

	  function getNextGalleryOrder(community, eventTitle) {
	    const normalizedTitle = normalizeGalleryText(eventTitle);
	    const existing = (adminContentCache.galeria || []).filter((row) =>
	      getGalleryRegionKey(row.categoria) === community &&
	      normalizeGalleryText(row.texto) === normalizedTitle
	    );
	    if (!existing.length) return 1;
	    return Math.max(...existing.map((row) => Number(row.orden) || 0)) + 1;
	  }

	  async function normalizeGalleryOrder(rows) {
	    const groups = new Map();

	    rows.forEach((row) => {
	      const communityKey = getGalleryRegionKey(row.categoria) || "sin-comunidad";
	      const eventTitle = String(row.texto || "Sin categoría").trim() || "Sin categoría";
	      const eventKey = normalizeGalleryText(eventTitle) || "sin-categoria";
	      const key = `${communityKey}::${eventKey}`;
	      if (!groups.has(key)) groups.set(key, []);
	      groups.get(key).push(row);
	    });

	    const updates = [];
	    groups.forEach((groupRows) => {
	      const ordenValues = groupRows.map((row) => Number(row.orden) || 0);
	      const hasDuplicates = new Set(ordenValues).size !== ordenValues.length;
	      if (!hasDuplicates) return;

	      groupRows
	        .slice()
	        .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0) || String(a.id).localeCompare(String(b.id)))
	        .forEach((row, index) => {
	          const newOrden = index + 1;
	          if (Number(row.orden) !== newOrden) {
	            row.orden = newOrden;
	            updates.push(updateAdminRow("galeria", row.id, { orden: newOrden }));
	          }
	        });
	    });

	    if (!updates.length) return;

	    try {
	      await Promise.all(updates);
	    } catch (error) {
	      console.error("No se pudo normalizar el orden de la galería", error);
	    }
	  }

	  function computeGalleryCategoryStats(rows) {
	    const groups = new Map();

	    rows.forEach((row) => {
	      const communityKey = getGalleryRegionKey(row.categoria) || "sin-comunidad";
	      const eventTitle = String(row.texto || "Sin categoría").trim() || "Sin categoría";
	      const eventKey = normalizeGalleryText(eventTitle) || "sin-categoria";
	      const key = `${communityKey}::${eventKey}`;

	      if (!groups.has(key)) groups.set(key, { hasPortada: false });
	      if (row.portada) groups.get(key).hasPortada = true;
	    });

	    const total = groups.size;
	    const missing = Array.from(groups.values()).filter((group) => !group.hasPortada).length;
	    return { total, missing };
	  }

	  function setAdminStatValue(id, value) {
	    const el = document.getElementById(id);
	    if (el) el.textContent = String(value);
	  }

	  function renderAdminStats() {
	    const eventos = adminContentCache.eventos || [];
	    const destacadas = adminContentCache.destacadas || [];
	    const galeria = adminContentCache.galeria || [];
	    const youtube = adminContentCache.youtube || [];

	    const eventosActivos = eventos.filter((row) => row.activa !== false).length;
	    const { total: totalCategorias, missing: categoriasSinPortada } = computeGalleryCategoryStats(galeria);

	    setAdminStatValue("statEventos", eventosActivos);
	    setAdminStatValue("statDestacadas", destacadas.length);
	    setAdminStatValue("statFotos", galeria.length);
	    setAdminStatValue("statYoutube", youtube.filter((row) => row.activa !== false).length);
	    setAdminStatValue("statPortadaFaltante", categoriasSinPortada);

	    const tile = document.getElementById("statPortadaTile");
	    const pill = document.getElementById("statPortadaPill");
	    if (!tile || !pill) return;

	    if (!totalCategorias) {
	      tile.classList.remove("is-warning");
	      pill.style.display = "none";
	      return;
	    }

	    const isComplete = categoriasSinPortada === 0;
	    tile.classList.toggle("is-warning", !isComplete);
	    pill.style.display = "";
	    pill.className = `admin-stat-pill ${isComplete ? "ok" : "warn"}`;
	    pill.textContent = isComplete ? "Completo" : "Revisar";
	  }

	  function getAdminToastStack() {
	    let stack = document.getElementById("adminToastStack");
	    if (!stack) {
	      stack = document.createElement("div");
	      stack.id = "adminToastStack";
	      stack.className = "admin-toast-stack";
	      document.body.appendChild(stack);
	    }
	    return stack;
	  }

	  function showAdminToast(kind, title, message) {
	    const stack = getAdminToastStack();
	    const toast = document.createElement("div");
	    toast.className = `admin-toast ${kind}`;
	    const icon = kind === "success" ? "✓" : kind === "error" ? "!" : "✦";
	    toast.innerHTML = `
	      <div class="admin-toast-icon">${icon}</div>
	      <div class="admin-toast-text"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span></div>
	      <button type="button" class="admin-toast-close" aria-label="Cerrar">✕</button>
	      <div class="admin-toast-bar"></div>
	    `;
	    stack.appendChild(toast);

	    const remove = () => toast.remove();
	    toast.querySelector(".admin-toast-close")?.addEventListener("click", remove);
	    window.setTimeout(remove, kind === "error" ? 7000 : 4500);
	  }
	  window.showAdminToast = showAdminToast;

	  function renderAdminError(containerId, error) {
	    const container = document.getElementById(containerId);
	    if (!container) return;
	    container.innerHTML = `
	      <div class="admin-empty admin-error">
	        No se pudo cargar. Revisa permisos RLS/policies en Supabase.
	      </div>
	    `;
	    console.error(error);
	  }

	  let adminContentCache = {
	    eventos: [],
	    destacadas: [],
	    galeria: [],
	    youtube: []
	  };

	  async function loadAdminContent() {
	    const results = await Promise.allSettled([
	      fetchAdminRows("eventos"),
	      fetchAdminRows("destacadas"),
	      fetchAdminRows("galeria"),
	      fetchAdminRows("youtube")
	    ]);

	    const eventos = results[0].status === "fulfilled" ? results[0].value : [];
	    const destacadas = results[1].status === "fulfilled" ? results[1].value : [];
	    const galeria = results[2].status === "fulfilled" ? results[2].value : [];
	    const youtube = results[3].status === "fulfilled" ? results[3].value : [];

	    adminContentCache = { eventos, destacadas, galeria, youtube };

	    if (results[2].status === "fulfilled") {
	      await normalizeGalleryOrder(galeria);
	    }

	    results[0].status === "fulfilled"
	      ? renderAdminList("adminEventosList", eventos, "eventos")
	      : renderAdminError("adminEventosList", results[0].reason);
	    results[1].status === "fulfilled"
	      ? renderAdminList("adminDestacadasList", destacadas, "destacadas")
	      : renderAdminError("adminDestacadasList", results[1].reason);
	    results[2].status === "fulfilled"
	      ? renderAdminGalleryGroups(galeria)
	      : renderAdminError("adminGaleriaList", results[2].reason);
	    if (results[2].status === "fulfilled") {
	      populateAdminGalleryEventOptions(galeria);
	    }
	    results[3].status === "fulfilled"
	      ? renderYoutubeAdminList("adminYoutubeList", youtube)
	      : renderAdminError("adminYoutubeList", results[3].reason);

	    renderAdminStats();
	  }

		  async function refreshAdminAndSite() {
		    await loadAdminContent();
		  }

		  async function persistAdminOrder(type, orderedIds) {
		    try {
		      await Promise.all(orderedIds.map((id, index) => updateAdminRow(type, id, { orden: index + 1 })));
		    } catch (error) {
		      console.error(error);
		      showAdminToast("error", "No se pudo guardar", "No se pudo guardar el nuevo orden. Intenta de nuevo.");
		    } finally {
		      await refreshAdminAndSite();
		    }
		  }

		  async function persistGalleryCategoryOrder(communityKey, orderedEventKeys) {
		    try {
		      const rows = adminContentCache.galeria || [];
		      const updates = [];

		      orderedEventKeys.forEach((eventKey, categoryIndex) => {
		        const categoryRows = rows
		          .filter((row) => {
		            const rowCommunity = getGalleryRegionKey(row.categoria) || "sin-comunidad";
		            const rowEventTitle = String(row.texto || "Sin categoría").trim() || "Sin categoría";
		            const rowEventKey = normalizeGalleryText(rowEventTitle) || "sin-categoria";
		            return rowCommunity === communityKey && rowEventKey === eventKey;
		          })
		          .sort((a, b) => Number(a.orden || 1) - Number(b.orden || 1));

		        categoryRows.forEach((row, photoIndex) => {
		          const newOrden = categoryIndex * 1000 + photoIndex + 1;
		          if (Number(row.orden || 1) !== newOrden) {
		            updates.push(updateAdminRow("galeria", row.id, { orden: newOrden }));
		          }
		        });
		      });

		      await Promise.all(updates);
		    } catch (error) {
		      console.error(error);
		      showAdminToast("error", "No se pudo guardar", "No se pudo guardar el nuevo orden de categorías. Intenta de nuevo.");
		    } finally {
		      await refreshAdminAndSite();
		    }
		  }

		  const ADMIN_SORTABLE_ITEM_SELECTOR = ".admin-content-item, .admin-gallery-event";

		  function getAdminSortableItemId(el) {
		    return el.classList.contains("admin-gallery-event")
		      ? el.dataset.galleryEventKey
		      : el.dataset.adminId;
		  }

		  function initAdminDragReorder(rootContainer, { onReorder } = {}) {
		    if (!rootContainer || rootContainer.dataset.sortableBound === "true") return;
		    rootContainer.dataset.sortableBound = "true";

		    let dragEl = null;
		    let dragParent = null;
		    let dragItemClass = null;

		    function getSiblingItems() {
		      return Array.from(dragParent.children).filter((el) => el.classList.contains(dragItemClass));
		    }

		    function onPointerMove(event) {
		      if (!dragEl || !dragParent) return;
		      const pointerY = event.clientY;
		      const siblings = getSiblingItems().filter((el) => el !== dragEl);
		      let insertBeforeEl = null;

		      for (const sibling of siblings) {
		        const rect = sibling.getBoundingClientRect();
		        if (pointerY < rect.top + rect.height / 2) {
		          insertBeforeEl = sibling;
		          break;
		        }
		      }

		      if (insertBeforeEl) {
		        if (insertBeforeEl !== dragEl.nextElementSibling) dragParent.insertBefore(dragEl, insertBeforeEl);
		      } else if (dragEl !== dragParent.lastElementChild) {
		        dragParent.appendChild(dragEl);
		      }
		    }

		    function finishDrag() {
		      if (!dragEl || !dragParent) return;
		      dragEl.classList.remove("is-dragging");
		      document.removeEventListener("pointermove", onPointerMove);
		      document.removeEventListener("pointerup", finishDrag);
		      document.removeEventListener("pointercancel", finishDrag);

		      const isCategory = dragItemClass === "admin-gallery-event";
		      const communityKey = isCategory
		        ? dragParent.closest(".admin-gallery-community")?.dataset.galleryCommunity
		        : null;
		      const orderedIds = getSiblingItems().map(getAdminSortableItemId);
		      dragEl = null;
		      dragParent = null;
		      dragItemClass = null;
		      onReorder?.(orderedIds, { isCategory, communityKey });
		    }

		    rootContainer.addEventListener("click", (event) => {
		      if (event.target.closest(".admin-drag-handle")) event.preventDefault();
		    });

		    rootContainer.addEventListener("pointerdown", (event) => {
		      const handle = event.target.closest(".admin-drag-handle");
		      if (!handle) return;
		      const item = handle.closest(ADMIN_SORTABLE_ITEM_SELECTOR);
		      if (!item) return;

		      event.preventDefault();
		      dragEl = item;
		      dragParent = item.parentElement;
		      dragItemClass = dragEl.classList.contains("admin-gallery-event") ? "admin-gallery-event" : "admin-content-item";
		      dragEl.classList.add("is-dragging");

		      document.addEventListener("pointermove", onPointerMove);
		      document.addEventListener("pointerup", finishDrag);
		      document.addEventListener("pointercancel", finishDrag);
		    });
		  }

  const ADMIN_EVENT_ICON_PRESETS = [
    ["ion:calendar-outline", "Calendario", "fa-calendar-days"], ["ion:people-outline", "Comunidad", "fa-people-group"],
    ["ion:book-outline", "Estudio bíblico", "fa-book-open"], ["ion:heart-outline", "Corazón", "fa-heart"],
    ["ion:hand-left-outline", "Oración", "fa-hands-praying"], ["ion:business-outline", "Iglesia", "fa-church"],
    ["ion:chatbubble-ellipses-outline", "Conversación", "fa-comments"], ["ion:musical-notes-outline", "Música", "fa-music"],
    ["ion:mic-outline", "Micrófono", "fa-microphone"], ["ion:headset-outline", "Audífonos", "fa-headphones"],
    ["ion:sparkles-outline", "Inspiración", "fa-wand-magic-sparkles"], ["ion:leaf-outline", "Naturaleza", "fa-leaf"],
    ["ion:flower-outline", "Flor", "fa-spa"], ["ion:sunny-outline", "Día", "fa-sun"], ["ion:moon-outline", "Noche", "fa-moon"],
    ["ion:star-outline", "Estrella", "fa-star"], ["ion:flame-outline", "Fuego", "fa-fire"], ["ion:home-outline", "Hogar", "fa-house"],
    ["ion:globe-outline", "Mundo", "fa-globe"], ["ion:notifications-outline", "Avisos", "fa-bell"],
    ["ion:camera-outline", "Cámara", "fa-camera"], ["ion:videocam-outline", "Video", "fa-video"], ["ion:gift-outline", "Celebración", "fa-gift"]
  ];

  function getAdminEditFields(type, row) {
	    if (type === "eventos") {
	      return [
	        { name: "icono", label: "Icono, emoji o imagen URL", type: "event-icon", value: row.icono || "✦" },
	        { name: "icono_file", label: "Cambiar icono con imagen (opcional)", type: "file" },
	        { name: "titulo", label: "Título", value: row.titulo || "" },
	        { name: "horario", label: "Horario", type: "schedule", value: row.horario || "" },
	        { name: "link", label: "Link", value: row.link || "" },
	        { name: "zona_horaria", label: "Zona horaria", type: "select-options", options: window.MCP_EVENT_TIMEZONES || [["Europe/Luxembourg", "Europa (CET)"]], value: row.zona_horaria || "Europe/Luxembourg" },
	        { name: "comunidad", label: "Para (comunidad de los avisos)", type: "select-options", options: [["", "Todas las comunidades"], ["Europa", "Europa"], ["Estados Unidos", "Estados Unidos"], ["República Dominicana", "República Dominicana"]], value: row.comunidad || "" },
	        { name: "notificar", label: "Notificación push al empezar", type: "switch", onLabel: "Avisar en la app cuando empiece", offLabel: "Sin aviso", value: row.notificar === false ? "false" : "true" },
	        { name: "orden", label: "Orden", type: "number", value: row.orden || 1 },
	        { name: "activa", label: "Publicado", type: "select", value: row.activa === false ? "false" : "true" }
	      ];
	    }

	    if (type === "destacadas") {
	      return [
	        { name: "foto_url", label: "URL pública actual", value: row.foto_url || "" },
	        { name: "foto_file", label: "Cambiar foto en Supabase (opcional)", type: "file" },
	        { name: "nombre", label: "Nombre", value: row.nombre || "" },
	        { name: "titulo", label: "Título", value: row.titulo || "" },
	        { name: "orden", label: "Orden", type: "number", value: row.orden || 1 },
	        { name: "activa", label: "Publicado", type: "select", value: row.activa === false ? "false" : "true" }
	      ];
	    }

	    if (type === "youtube") {
	      return [
	        { name: "link", label: "Link o ID del video de YouTube", value: row.video_id || "" },
	        { name: "titulo", label: "Título", value: row.titulo || "" },
	        { name: "subtitulo", label: "Subtítulo", value: row.subtitulo || "" },
	        { name: "etiqueta", label: "Etiqueta", value: row.etiqueta || "Conferencia" },
	        { name: "orden", label: "Orden", type: "number", value: row.orden || 1 },
	        { name: "activa", label: "Publicado", type: "select", value: row.activa === false ? "false" : "true" }
	      ];
	    }

	    return [
	      { name: "foto_url", label: "URL pública actual", value: row.foto_url || "" },
	      { name: "foto_file", label: "Cambiar foto en Supabase (opcional)", type: "file" },
	      { name: "categoria", label: "Comunidad", type: "select-category", value: row.categoria || "usa" },
	      { name: "texto", label: "Categoría / evento", value: row.texto || "" },
	      { name: "orden", label: "Orden", type: "number", value: row.orden || 1 },
	      { name: "activa", label: "Publicado", type: "select", value: row.activa === false ? "false" : "true" },
	      { name: "portada", label: "Usar como foto de portada de esta categoría", type: "checkbox", value: row.portada ? "true" : "false" }
	    ];
	  }

	  function openAdminEditModal(type, row) {
	    return new Promise((resolve) => {
	      const fields = getAdminEditFields(type, row);
	      const typeLabel = type === "eventos" ? "evento" : type === "destacadas" ? "destacada" : "foto";
	      const modal = document.createElement("div");
	      modal.className = "admin-edit-modal";
	      modal.innerHTML = `
	        <div class="admin-edit-card" role="dialog" aria-modal="true">
	          <h3>Editar ${escapeHtml(typeLabel)}</h3>
	          <form class="admin-edit-form">
	            ${fields.map((field) => {
	              if (field.type === "event-icon") {
	                return `
	                  <label><span>${escapeHtml(field.label)}</span><input type="text" name="${escapeHtml(field.name)}" value="${escapeHtml(field.value)}" placeholder="Elige un icono o escribe emoji/URL" /></label>
	                  <div class="admin-event-icon-presets" aria-label="Iconos predeterminados"><span>Iconos predeterminados</span><div class="admin-event-icon-options" data-event-icon-picker="${escapeHtml(field.name)}">
	                    ${ADMIN_EVENT_ICON_PRESETS.map(([value, label, iconClass]) => `<button type="button" data-event-icon="${escapeHtml(value)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" class="${field.value === value ? "is-active" : ""}"><i class="fa-solid ${escapeHtml(iconClass)}"></i></button>`).join("")}
	                  </div></div>
	                `;
	              }

	              if (field.type === "select-options") {
	                return `
	                  <label>
	                    <span>${escapeHtml(field.label)}</span>
	                    <select name="${escapeHtml(field.name)}">
	                      ${(field.options || []).map(([value, label]) => `<option value="${escapeHtml(value)}" ${String(field.value) === String(value) ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
	                    </select>
	                  </label>
	                `;
	              }

	              // On/off fields render as a switch; a hidden input keeps the
	              // "true"/"false" value the save code already expects.
	              if (field.type === "select" || field.type === "switch") {
	                const isOn = String(field.value) !== "false";
	                const onLabel = field.onLabel || "Visible en la web";
	                const offLabel = field.offLabel || "Oculto";
	                return `
	                  <label class="admin-switch-field">
	                    <span class="admin-switch-field-copy">
	                      <strong>${escapeHtml(field.label)}</strong>
	                      <small data-switch-state data-on="${escapeHtml(onLabel)}" data-off="${escapeHtml(offLabel)}">${escapeHtml(isOn ? onLabel : offLabel)}</small>
	                    </span>
	                    <input type="checkbox" class="admin-switch-input" data-switch-for="${escapeHtml(field.name)}" ${isOn ? "checked" : ""} />
	                    <input type="hidden" name="${escapeHtml(field.name)}" value="${isOn ? "true" : "false"}" />
	                  </label>
	                `;
	              }

	              if (field.type === "select-category") {
	                return `
	                  <label>
	                    <span>${escapeHtml(field.label)}</span>
	                    <select name="${escapeHtml(field.name)}">
	                      <option value="usa" ${field.value === "usa" ? "selected" : ""}>USA</option>
	                      <option value="rd" ${field.value === "rd" ? "selected" : ""}>RD</option>
	                      <option value="eu" ${field.value === "eu" ? "selected" : ""}>EU</option>
	                    </select>
	                  </label>
	                `;
	              }

	              if (field.type === "checkbox") {
	                return `
	                  <label class="admin-checkbox-label">
	                    <input type="checkbox" name="${escapeHtml(field.name)}" ${field.value === "true" ? "checked" : ""}>
	                    ${escapeHtml(field.label)}
	                  </label>
	                `;
	              }

	              if (field.type === "file") {
	                return `
	                  <label>
	                    <span>${escapeHtml(field.label)}</span>
	                    <input type="file" name="${escapeHtml(field.name)}" accept="image/*">
	                    <small class="admin-edit-help">Si eliges una imagen nueva, se sube al bucket y reemplaza la URL actual.</small>
	                  </label>
	                `;
	              }

	              if (field.type === "schedule") {
	                const parts = getScheduleParts(field.value);
	                const timeParts = splitTimeValue(parts.time);
	                const dayCheckboxes = EVENT_WEEK_DAYS.map((day) => `
	                  <label>
	                    <input type="checkbox" name="${escapeHtml(field.name)}_dias" value="${escapeHtml(day)}" ${parts.days.includes(day) ? "checked" : ""}>
	                    ${escapeHtml(day)}
	                  </label>
	                `).join("");
	                return `
	                  <div class="admin-edit-schedule" data-schedule-group="${escapeHtml(field.name)}">
	                    <span>${escapeHtml(field.label)}</span>
	                    <select name="${escapeHtml(field.name)}_frecuencia" data-schedule-frequency>
	                      <option value="diario" ${parts.frequency === "diario" ? "selected" : ""}>Diario</option>
	                      <option value="semanal" ${parts.frequency === "semanal" ? "selected" : ""}>Semanal</option>
	                      <option value="dos-veces" ${parts.frequency === "dos-veces" ? "selected" : ""}>Dos veces a la semana</option>
	                    </select>
	                    <div class="admin-schedule-days" data-schedule-days>
	                      <span>Día(s)</span>
	                      ${dayCheckboxes}
	                    </div>
	                    <div class="admin-time-selects">
	                      <select name="${escapeHtml(field.name)}_hora" required>
	                        ${getHourOptions(timeParts.hour)}
	                      </select>
	                      <select name="${escapeHtml(field.name)}_minutos" required>
	                        ${getMinuteOptions(timeParts.minutes)}
	                      </select>
	                    </div>
	                  </div>
	                `;
	              }

	              return `
	                <label>
	                  <span>${escapeHtml(field.label)}</span>
	                  <input
	                    type="${field.type === "number" ? "number" : field.type === "time" ? "time" : "text"}"
	                    name="${escapeHtml(field.name)}"
	                    value="${escapeHtml(field.value)}"
	                    ${field.type === "number" ? "min=\"1\"" : ""}
	                    ${field.type === "time" ? "required" : ""}
	                  >
	                </label>
	              `;
	            }).join("")}
	            <div class="admin-edit-actions">
	              <button type="button" class="admin-edit-cancel">Cancelar</button>
	              <button type="submit">Guardar</button>
	            </div>
	          </form>
	        </div>
	      `;

	      function close(value) {
	        document.body.style.overflow = "";
	        modal.remove();
	        resolve(value);
	      }

	      document.body.appendChild(modal);
	      document.body.style.overflow = "hidden";
	      modal.querySelectorAll("[data-event-icon]").forEach((button) => button.addEventListener("click", () => {
	        const picker = button.closest("[data-event-icon-picker]") || button.closest(".admin-event-icon-presets");
	        const fieldName = picker?.getAttribute("data-event-icon-picker") || "icono";
	        const input = modal.querySelector(`input[name="${fieldName}"]`);
	        if (input) { input.value = button.getAttribute("data-event-icon") || ""; input.dispatchEvent(new Event("input", { bubbles: true })); }
	        picker?.querySelectorAll("[data-event-icon]").forEach((item) => item.classList.toggle("is-active", item === button));
	      }));
	      modal.querySelectorAll("[data-schedule-group]").forEach((group) => {
	        const frequencySelect = group.querySelector("[data-schedule-frequency]");
	        const daysContainer = group.querySelector("[data-schedule-days]");
	        updateScheduleDaysVisibility(frequencySelect, daysContainer);
	        frequencySelect?.addEventListener("change", () => updateScheduleDaysVisibility(frequencySelect, daysContainer));
	      });
	      modal.querySelector("input, select")?.focus();

	      modal.addEventListener("click", (event) => {
	        if (event.target === modal) close(null);
	      });

	      modal.querySelector(".admin-edit-cancel")?.addEventListener("click", () => close(null));
	      modal.querySelector(".admin-edit-form")?.addEventListener("submit", (event) => {
	        event.preventDefault();
	        const formData = new FormData(event.currentTarget);
	        const values = Object.fromEntries(formData.entries());
	        const photoFile = formData.get("foto_file");
	        const iconFile = formData.get("icono_file");
	        if (photoFile instanceof File && photoFile.size > 0) {
	          values.foto_file = photoFile;
	        } else {
	          delete values.foto_file;
	        }
	        if (iconFile instanceof File && iconFile.size > 0) {
	          values.icono_file = iconFile;
	        } else {
	          delete values.icono_file;
	        }
	        fields.filter((field) => field.type === "checkbox").forEach((field) => {
	          const checkboxInput = event.currentTarget.querySelector(`input[name="${field.name}"]`);
	          values[field.name] = checkboxInput?.checked ? "true" : "false";
	        });
	        if (type === "eventos") {
	          try {
	            values.horario = buildEventSchedule({
	              frequency: values.horario_frecuencia,
	              days: formData.getAll("horario_dias"),
	              time: combineTimeParts(values.horario_hora, values.horario_minutos)
	            });
	          } catch (error) {
	            alert(error?.message || "Completa el horario del evento.");
	            return;
	          }
	        }
	        close(values);
	      });
	    });
	  }

	  async function resolveEditedPhotoUrl(values, currentUrl, folder) {
	    if (values.foto_file instanceof File && values.foto_file.size > 0) {
	      return uploadImageToSupabaseBucket(values.foto_file, "mcp930-images", folder);
	    }

	    return values.foto_url || currentUrl || "";
	  }

	  async function resolveEditedIconUrl(values, currentIcon) {
	    if (values.icono_file instanceof File && values.icono_file.size > 0) {
	      return uploadImageToSupabaseBucket(values.icono_file, "mcp930-images", "eventos");
	    }

	    return values.icono || currentIcon || "✦";
	  }

	  async function editAdminItem(type, id) {
	    const row = adminContentCache[type]?.find((item) => String(item.id) === String(id));
	    if (!row) return;
	    const values = await openAdminEditModal(type, row);
	    if (!values) return;

	    if (type === "eventos") {
	      const icono = await resolveEditedIconUrl(values, row.icono);
	      await updateAdminRow("eventos", id, {
	        icono,
	        titulo: values.titulo || "",
	        horario: formatTimeForDisplay(values.horario),
	        link: values.link || "",
	        zona_horaria: values.zona_horaria || row.zona_horaria || "Europe/Luxembourg",
	        notificar: values.notificar !== "false",
	        comunidad: values.comunidad || null,
	        orden: Number(values.orden || 1),
	        activa: values.activa !== "false"
	      });
	    }

	    if (type === "destacadas") {
	      const fotoUrl = await resolveEditedPhotoUrl(values, row.foto_url, "destacadas");
	      await updateAdminRow("destacadas", id, {
	        foto_url: fotoUrl,
	        nombre: values.nombre || "",
	        titulo: values.titulo || "",
	        orden: Number(values.orden || 1),
	        activa: values.activa !== "false"
	      });
	    }

	    if (type === "galeria") {
	      const fotoUrl = await resolveEditedPhotoUrl(values, row.foto_url, "galeria");
	      const categoria = values.categoria || "usa";
	      const texto = values.texto || "";
	      const isPortada = values.portada === "true";
	      if (isPortada) {
	        const client = getAdminSupabaseClient();
	        await client.from("galeria").update({ portada: false }).eq("categoria", categoria).eq("texto", texto).neq("id", id);
	      }
	      await updateAdminRow("galeria", id, {
	        foto_url: fotoUrl,
	        categoria,
	        texto,
	        orden: Number(values.orden || 1),
	        activa: values.activa !== "false",
	        portada: isPortada
	      });
	    }

	    if (type === "youtube") {
	      const videoId = extractYouTubeVideoId(values.link);
	      if (!videoId) {
	        showAdminToast("error", "Link inválido", "No se pudo reconocer el link o ID de YouTube.");
	        return;
	      }
	      await updateAdminRow("youtube", id, {
	        video_id: videoId,
	        titulo: values.titulo || "",
	        subtitulo: values.subtitulo || "",
	        etiqueta: values.etiqueta || "Conferencia",
	        orden: Number(values.orden || 1),
	        activa: values.activa !== "false"
	      });
	    }

	    await refreshAdminAndSite();
	  }

	  async function handleAdminListAction(event) {
	    const button = event.target.closest("[data-admin-action]");
	    if (!button) return;

	    const item = button.closest(".admin-content-item");
	    const type = item?.dataset.adminType;
	    const id = item?.dataset.adminId;
	    const action = button.dataset.adminAction;
	    const row = adminContentCache[type]?.find((entry) => String(entry.id) === String(id));

	    if (!type || !id || !row) return;

	    try {
	      if (action === "edit") {
	        await editAdminItem(type, id);
	      }

	      if (action === "toggle") {
	        await updateAdminRow(type, id, { activa: row.activa === false });
	        await refreshAdminAndSite();
	      }

	      if (action === "portada" && type === "galeria") {
	        const makePortada = !row.portada;
	        if (makePortada) {
	          const client = getAdminSupabaseClient();
	          await client.from("galeria").update({ portada: false }).eq("categoria", row.categoria).eq("texto", row.texto);
	        }
	        await updateAdminRow("galeria", id, { portada: makePortada });
	        await refreshAdminAndSite();
	      }

	      if (action === "delete" && window.confirm("¿Quieres borrar este contenido?")) {
	        await deleteAdminRow(type, id);
	        await refreshAdminAndSite();
	      }
	    } catch (error) {
	      console.error(error);
	      const details = [
	        error?.message,
	        error?.details,
	        error?.hint,
	        error?.code
	      ].filter(Boolean).join("\n");
	      showAdminToast("error", "No se pudo completar la acción", details || "Revisa Supabase y las políticas de permisos.");
	    }
	  }

	  function getVisibleEventsForImport() {
	    return Array.from(document.querySelectorAll("#eventsGrid .card")).map((card, index) => ({
	      icono: card.querySelector(".card-icon img")?.getAttribute("src") || card.querySelector(".card-icon")?.textContent.trim() || "✦",
	      titulo: card.querySelector("h3")?.textContent.trim() || "",
	      horario: card.querySelector("p")?.textContent.trim() || "",
	      link: card.querySelector("a")?.getAttribute("href") || "#",
	      orden: index + 1,
	      activa: true
	    })).filter((item) => item.titulo);
	  }

	  function getVisibleYoutubeForImport() {
	    const visibleItems = Array.from(document.querySelectorAll("#ytGrid .yt-card")).map((card, index) => ({
	      video_id: card.dataset.videoId || "",
	      titulo: card.dataset.title || card.querySelector("h3")?.textContent.trim() || "",
	      subtitulo: card.dataset.sub || card.querySelector("p")?.textContent.trim() || "",
	      etiqueta: card.querySelector(".yt-tag")?.textContent.trim() || "Conferencia",
	      orden: index + 1,
	      activa: true
	    })).filter((item) => item.video_id && item.titulo);

	    if (visibleItems.length) return visibleItems;

	    return getLocalYoutubeFallback().map((item, index) => ({
	      video_id: item.video_id,
	      titulo: item.titulo,
	      subtitulo: item.subtitulo || "",
	      etiqueta: item.etiqueta || "Conferencia",
	      orden: item.orden || index + 1,
	      activa: true
	    }));
	  }

	  function getVisibleInviteesForImport() {
	    const visibleItems = Array.from(document.querySelectorAll("#inviteesTrack .card")).map((card, index) => ({
	      foto_url: card.dataset.foto || card.querySelector("img")?.getAttribute("src") || "",
	      nombre: card.dataset.nombre || card.querySelector("h3")?.textContent.trim() || "",
	      titulo: card.dataset.titulo || card.querySelector(".invitee-title")?.textContent.trim() || "",
	      orden: index + 1,
	      activa: true
	    })).filter((item) => item.foto_url && item.nombre);

	    const fallbackItems = getLocalInviteesFallback().map((item, index) => ({
	      foto_url: item.foto,
	      nombre: item.nombre,
	      titulo: item.titulo,
	      orden: item.orden || index + 1,
	      activa: true
	    }));

	    return [...visibleItems, ...fallbackItems];
	  }

	  function getVisibleGalleryForImport() {
	    const regions = [
	      { id: "usa", categoria: "usa" },
	      { id: "rd", categoria: "rd" },
	      { id: "eu", categoria: "eu" }
	    ];

	    const visibleItems = regions.flatMap((region) => {
	      const container = document.getElementById(region.id);
	      if (!container) return [];

	      const stacks = Array.from(container.querySelectorAll(".gallery-stack-card"));
	      if (stacks.length) {
	        return stacks.flatMap((stack, stackIndex) => {
	          let images = [];
	          try {
	            images = JSON.parse(stack.dataset.images || "[]");
	          } catch (error) {
	            images = [];
	          }

	          return [...new Set(images)].map((src, imageIndex) => ({
	            foto_url: src,
	            categoria: region.categoria,
	            texto: stack.dataset.title || "Actividad",
	            orden: stackIndex + imageIndex + 1,
	            activa: true
	          }));
	        });
	      }

	      return Array.from(container.querySelectorAll("img")).map((img, index) => ({
	        foto_url: img.getAttribute("src") || "",
	        categoria: region.categoria,
	        texto: img.getAttribute("alt") || "Actividad",
	        orden: index + 1,
	        activa: true
	      }));
	    }).filter((item) => item.foto_url);

	    const fallbackItems = getLocalGalleryFallback().map((item, index) => ({
	      foto_url: item.foto,
	      categoria: getGalleryRegionKey(item.categoria) || "usa",
	      texto: item.texto || "Actividad",
	      orden: item.orden || index + 1,
	      activa: true
	    }));

	    return [...visibleItems, ...fallbackItems];
	  }

	  function isDuplicateAdminItem(type, item) {
	    const rows = adminContentCache[type] || [];
	    if (type === "eventos") {
	      return rows.some((row) => normalizeGalleryText(row.titulo) === normalizeGalleryText(item.titulo));
	    }

	    if (type === "destacadas") {
	      return rows.some((row) =>
	        normalizeGalleryText(row.nombre) === normalizeGalleryText(item.nombre) ||
	        String(row.foto_url || "") === String(item.foto_url || "")
	      );
	    }

	    return rows.some((row) => String(row.foto_url || "") === String(item.foto_url || ""));
	  }

	  function isMcpStorageUrl(value) {
	    return String(value || "").includes("/storage/v1/object/public/mcp930-images/");
	  }

	  function shouldCopyImageToStorage(value) {
	    const raw = String(value || "").trim();
	    if (!raw || raw === "✦") return false;
	    if (isMcpStorageUrl(raw)) return false;
	    return isImageUrl(raw) || raw.startsWith("assets/");
	  }

	  function buildImportFileName(sourceUrl, fallbackName = "imagen") {
	    try {
	      const url = new URL(sourceUrl, window.location.href);
	      const name = decodeURIComponent(url.pathname.split("/").pop() || fallbackName);
	      return name.includes(".") ? name : `${name}.jpg`;
	    } catch (_) {
	      return `${fallbackName}.jpg`;
	    }
	  }

	  function getGoogleDriveImageId(sourceUrl) {
	    try {
	      const url = new URL(sourceUrl, window.location.href);
	      if (!url.hostname.includes("drive.google.com")) return "";

	      const queryId = url.searchParams.get("id");
	      if (queryId) return queryId;

	      const filePathMatch = url.pathname.match(/\/d\/([^/]+)/);
	      return filePathMatch?.[1] || "";
	    } catch (_) {
	      return "";
	    }
	  }

	  function getImportFetchUrl(sourceUrl) {
	    const driveId = getGoogleDriveImageId(sourceUrl);
	    if (driveId) return `https://lh3.googleusercontent.com/d/${driveId}=w1200`;
	    return new URL(sourceUrl, window.location.href).href;
	  }

	  async function uploadImageUrlToMcpStorage(sourceUrl, folder, fallbackName) {
	    if (!shouldCopyImageToStorage(sourceUrl)) return sourceUrl;

	    const absoluteUrl = getImportFetchUrl(sourceUrl);
	    const response = await fetch(absoluteUrl, { cache: "no-store" });

	    if (!response.ok) {
	      throw new Error(`No pude leer la imagen para importarla al bucket: ${sourceUrl}`);
	    }

	    const blob = await response.blob();
	    const type = blob.type || "image/jpeg";
	    const fileName = buildImportFileName(sourceUrl, fallbackName);
	    const file = new File([blob], fileName, { type });

	    return uploadImageToSupabaseBucket(file, "mcp930-images", folder);
	  }

	  function findExistingImportedItem(type, item) {
	    const rows = adminContentCache[type] || [];

	    if (type === "eventos") {
	      return rows.find((row) => normalizeGalleryText(row.titulo) === normalizeGalleryText(item.titulo));
	    }

	    if (type === "destacadas") {
	      return rows.find((row) =>
	        normalizeGalleryText(row.nombre) === normalizeGalleryText(item.nombre) ||
	        String(row.foto_url || "") === String(item.foto_url || "")
	      );
	    }

	    if (type === "youtube") {
	      return rows.find((row) => String(row.video_id || "") === String(item.video_id || ""));
	    }

	    return rows.find((row) => String(row.foto_url || "") === String(item.foto_url || ""));
	  }

	  async function prepareImportedItemForStorage(type, item) {
	    if (type === "eventos") {
	      return {
	        ...item,
	        icono: await uploadImageUrlToMcpStorage(item.icono, "eventos", item.titulo || "evento")
	      };
	    }

	    if (type === "destacadas") {
	      return {
	        ...item,
	        foto_url: await uploadImageUrlToMcpStorage(item.foto_url, "destacadas", item.nombre || "destacada")
	      };
	    }

	    if (type === "youtube") {
	      return { ...item };
	    }

	    return {
	      ...item,
	      foto_url: await uploadImageUrlToMcpStorage(item.foto_url, "galeria", item.texto || "galeria")
	    };
	  }

	  async function migrateExistingAdminImagesToStorage(type) {
	    if (type === "youtube") return 0;

	    const table = type === "eventos" ? "eventos" : type === "destacadas" ? "destacadas" : "galeria";
	    const rows = adminContentCache[type] || [];
	    let updated = 0;

	    for (const row of rows) {
	      if (type === "eventos") {
	        if (!shouldCopyImageToStorage(row.icono)) continue;
	        const icono = await uploadImageUrlToMcpStorage(row.icono, "eventos", row.titulo || "evento");
	        if (isMcpStorageUrl(icono)) {
	          await updateAdminRow(table, row.id, { icono });
	          updated += 1;
	        }
	        continue;
	      }

	      if (!shouldCopyImageToStorage(row.foto_url)) continue;
	      const folder = type === "destacadas" ? "destacadas" : "galeria";
	      const fallback = type === "destacadas" ? row.nombre : row.texto;
	      const fotoUrl = await uploadImageUrlToMcpStorage(row.foto_url, folder, fallback || type);

	      if (isMcpStorageUrl(fotoUrl)) {
	        await updateAdminRow(table, row.id, { foto_url: fotoUrl });
	        updated += 1;
	      }
	    }

	    return updated;
	  }

	  async function importVisibleAdminContent(type) {
	    const table = type === "eventos" ? "eventos" : type === "destacadas" ? "destacadas" : type === "youtube" ? "youtube" : "galeria";
	    const items = type === "eventos"
	      ? getVisibleEventsForImport()
	      : type === "destacadas"
	        ? getVisibleInviteesForImport()
	        : type === "youtube"
	          ? getVisibleYoutubeForImport()
	          : getVisibleGalleryForImport();
	    const freshItems = [];
	    let updatedItems = await migrateExistingAdminImagesToStorage(type);

	    for (const item of items) {
	      const existing = findExistingImportedItem(type, item);
	      const preparedItem = await prepareImportedItemForStorage(type, item);

	      if (!existing) {
	        freshItems.push(preparedItem);
	        continue;
	      }

	      if (type === "eventos" && shouldCopyImageToStorage(existing.icono) && isMcpStorageUrl(preparedItem.icono)) {
	        await updateAdminRow(table, existing.id, { icono: preparedItem.icono });
	        updatedItems += 1;
	      }

	      if (type !== "eventos" && type !== "youtube" && shouldCopyImageToStorage(existing.foto_url) && isMcpStorageUrl(preparedItem.foto_url)) {
	        await updateAdminRow(table, existing.id, { foto_url: preparedItem.foto_url });
	        updatedItems += 1;
	      }
	    }

	    if (!freshItems.length && !updatedItems) {
	      showAdminToast("info", "Nada que importar", "No encontré contenido nuevo para importar.");
	      return;
	    }

	    const client = getAdminSupabaseClient();
	    if (freshItems.length) {
	      const { error } = await client.from(table).insert(freshItems);
	      if (error) throw error;
	    }

	    await refreshAdminAndSite();
	    showAdminToast("success", "Importación completa", `Importados ${freshItems.length} elementos. Actualizados ${updatedItems} enlaces al bucket.`);
	  }

	  document.querySelectorAll("[data-admin-import]").forEach((button) => {
	    button.addEventListener("click", async function () {
	      if (this.disabled) return;
	      const originalLabel = this.textContent;
	      this.disabled = true;
	      this.textContent = "Importando...";
	      try {
	        await importVisibleAdminContent(this.dataset.adminImport);
	      } catch (error) {
	        console.error(error);
	        const details = [
	          error?.message,
	          error?.details,
	          error?.hint,
	          error?.code
	        ].filter(Boolean).join("\n");
	        showAdminToast("error", "No se pudo importar", details || "Revisa permisos de insert en Supabase.");
	      } finally {
	        this.disabled = false;
	        this.textContent = originalLabel;
	      }
	    });
	  });

	  async function hasPrivateAccessGranted() {
	    const client = getAdminSupabaseClient();
	    const { data, error } = await client.auth.getSession();
	    if (error) {
	      console.warn("No se pudo verificar la sesión de Supabase.", error);
	      return false;
	    }

	    return Boolean(data?.session);
	  }

	  async function getCurrentAdminRole() {
	    const client = getAdminSupabaseClient();
	    const { data: userData, error: userError } = await client.auth.getUser();
	    if (userError || !userData?.user) throw new Error("No se pudo verificar el rol de acceso.");
	    const { data, error } = await client
	      .from("user_roles")
	      .select("is_super_admin,permissions,is_revoked,nombre")
	      .eq("user_id", userData.user.id)
	      .maybeSingle();
	    if (error) throw new Error("No se pudo verificar el rol de acceso.");
	    return {
	      is_super_admin: Boolean(data?.is_super_admin),
	      permissions: Array.isArray(data?.permissions) ? data.permissions : ["read_only"],
	      is_revoked: Boolean(data?.is_revoked),
	      nombre: String(data?.nombre || "").trim()
	    };
	  }

	  function adminPermissionCheckboxes(access, { forceDisabled, birthdayEditable } = {}) {
	    const isSuperAdmin = Boolean(access?.is_super_admin);
	    const permissions = Array.isArray(access?.permissions) ? access.permissions : [];
	    const superDisabled = forceDisabled ? "disabled" : "";
	    return `
	      <label class="admin-permission-check"><input type="checkbox" data-permission="birthday_calendar" ${permissions.includes("birthday_calendar") ? "checked" : ""} ${birthdayEditable ? "" : superDisabled} /> Calendario de cumpleaños (aviso 2 días antes)</label>
	      <label class="admin-permission-check admin-super-admin-check"><input type="checkbox" data-permission="super_admin" ${isSuperAdmin ? "checked" : ""} ${superDisabled} /> Super Admin</label>
	    `;
	  }

	  function readPermissionCheckboxes(container) {
	    const isSuperAdmin = Boolean(container.querySelector('[data-permission="super_admin"]')?.checked);
	    const permissions = [];
	    // Independent of Super Admin: decides who receives the 2-day birthday reminder.
	    if (container.querySelector('[data-permission="birthday_calendar"]')?.checked) permissions.push("birthday_calendar");
	    return { isSuperAdmin, permissions };
	  }

	  function wirePermissionCheckboxGroup(container) {
	    const superAdminInput = container.querySelector('[data-permission="super_admin"]');
	    const otherInputs = [];
	    superAdminInput?.addEventListener("change", function () {
	      otherInputs.forEach((input) => {
	        input.disabled = this.checked;
	        if (this.checked) input.checked = false;
	      });
	    });
	  }

	  async function invokeManageUsers(body) {
	    const client = getAdminSupabaseClient();
	    const { data, error } = await client.functions.invoke("manage-users", { body });
	    if (!error) return data;
	    let message = error.message || "No se pudo gestionar el usuario.";
	    if (error.context) {
	      try {
	        const payload = await error.context.clone().json();
	        message = payload?.error || message;
	      } catch (_) {}
	    }
	    throw new Error(message);
	  }

	  let adminRolesCache = [];

	  function matchesRoleFilter(entry, filter) {
	    if (filter === "all") return true;
	    if (filter === "revoked") return Boolean(entry.isRevoked);
	    if (filter === "super_admin") return Boolean(entry.isSuperAdmin);
	    if (filter === "with_role") return !entry.isRevoked && !entry.isSuperAdmin && Boolean(entry.roleName);
	    if (filter === "no_role") return !entry.isRevoked && !entry.isSuperAdmin && !entry.roleName;
	    return !entry.isRevoked && (entry.permissions || []).includes(filter);
	  }

	  function renderAdminRolesList() {
	    if (!adminRolesList) return;
	    const searchTerm = document.getElementById("adminRolesSearch")?.value.trim().toLowerCase() || "";
	    const filter = document.getElementById("adminRolesFilter")?.value || "all";
	    const users = adminRolesCache.filter((entry) => {
	      const matchesSearch = !searchTerm
        || String(entry.email || "").toLowerCase().includes(searchTerm)
        || String(entry.nombre || "").toLowerCase().includes(searchTerm);
	      return matchesSearch && matchesRoleFilter(entry, filter);
	    });
	    const countEl = document.getElementById("adminRolesCount");
	    if (countEl) countEl.textContent = String(adminRolesCache.length);
	    adminRolesList.innerHTML = users.length ? users.map((entry) => {
	      const isCurrentUser = Boolean(entry.isCurrentUser);
	      const isRevoked = Boolean(entry.isRevoked);
	      const access = { is_super_admin: entry.isSuperAdmin, permissions: entry.permissions || ["read_only"] };
	      return `
	        <div class="admin-role-row${isRevoked ? " is-revoked" : ""}">
	          <div class="admin-role-identity">
	            <input type="text" class="admin-role-name-input" data-role-user-id="${escapeHtml(entry.userId)}" value="${escapeHtml(entry.nombre || "")}" placeholder="Agregar nombre" maxlength="120" aria-label="Nombre de ${escapeHtml(entry.email || "usuario")}" />
            <strong>${escapeHtml(entry.email || "Cuenta sin email")}</strong>
	            <small>${isCurrentUser ? "Tu cuenta · Super Admin" : isRevoked ? "Acceso revocado" : entry.isSuperAdmin ? "Super Admin" : entry.roleName ? `Rol: ${escapeHtml(entry.roleName)}` : "Sin rol asignado"}</small>
	          </div>
	          <div class="admin-permission-group" data-role-user-id="${escapeHtml(entry.userId)}" ${isCurrentUser ? 'data-self="true"' : ""} aria-label="Permisos de ${escapeHtml(entry.email || "usuario")}">
	            ${adminPermissionCheckboxes(access, { forceDisabled: isCurrentUser || isRevoked, birthdayEditable: isCurrentUser && !isRevoked })}
	          </div>
	          <div class="admin-role-actions">
	            <button type="button" class="admin-role-access-btn password-reset" data-password-reset data-role-user-id="${escapeHtml(entry.userId)}" data-role-user-email="${escapeHtml(entry.email || "")}">Cambiar contraseña</button>
	            ${isCurrentUser ? "" : `<button type="button" class="admin-role-access-btn${isRevoked ? " restore" : ""}" data-access-action="${isRevoked ? "restore" : "revoke"}" data-role-user-id="${escapeHtml(entry.userId)}">${isRevoked ? "Restaurar acceso" : "Revocar acceso"}</button>`}
	          </div>
	        </div>
	      `;
	    }).join("") : `<div class="admin-empty">${adminRolesCache.length ? "Ningún usuario coincide con la búsqueda." : "No hay cuentas autorizadas."}</div>`;
	    adminRolesList.querySelectorAll(".admin-permission-group").forEach((group) => wirePermissionCheckboxGroup(group));
	  }

	  async function loadAdminRoles() {
	    if (!adminRolesList) return;
	    const [result, assignments] = await Promise.all([
	      invokeManageUsers({ action: "list" }),
	      getAdminSupabaseClient().from("admin_role_assignments").select("user_id,admin_roles(name)").then((r) => r.data || [], () => []),
	    ]);
	    const roleNames = new Map(assignments.map((a) => [a.user_id, (Array.isArray(a.admin_roles) ? a.admin_roles[0]?.name : a.admin_roles?.name) || null]));
	    const users = (Array.isArray(result?.users) ? result.users : []).map((u) => ({ ...u, roleName: roleNames.get(u.userId) || null }));
	    users.sort((a, b) => String(a.email || "").localeCompare(String(b.email || ""), "es"));
	    const currentUser = users.find((entry) => entry.isCurrentUser);
	    if (adminCurrentEmail && currentUser?.email) {
	      adminCurrentEmail.value = currentUser.email;
	      window.McpFormDirty?.markSaved(adminCurrentEmailForm);
	    }
	    adminRolesCache = users;
	    renderAdminRolesList();
	  }

	  document.getElementById("adminRolesSearch")?.addEventListener("input", renderAdminRolesList);
	  document.getElementById("adminRolesFilter")?.addEventListener("change", renderAdminRolesList);

	  adminRolesList?.addEventListener("change", async function (event) {
	    const checkbox = event.target.closest('[data-permission]');
	    if (!checkbox) return;
	    const group = event.target.closest(".admin-permission-group");
	    if (!group) return;
	    const userId = group.dataset.roleUserId;
	    if (group.dataset.self === "true") {
	      if (checkbox.dataset.permission !== "birthday_calendar") return;
	      const enabled = checkbox.checked;
	      checkbox.disabled = true;
	      try {
	        await invokeManageUsers({ action: "set_my_birthday_calendar", enabled });
	        showAdminToast("success", "Aviso de cumpleaños", enabled ? "Recibirás el aviso 2 días antes de cada cumpleaños." : "Ya no recibirás el aviso de cumpleaños.");
	        await loadAdminRoles();
	      } catch (error) {
	        checkbox.checked = !enabled;
	        checkbox.disabled = false;
	        showAdminToast("error", "No se pudo actualizar", error?.message || "Intenta nuevamente.");
	      }
	      return;
	    }
	    const inputs = Array.from(group.querySelectorAll("[data-permission]"));
	    const previousState = inputs.map((input) => ({ input, checked: input.checked, disabled: input.disabled }));
	    inputs.forEach((input) => { input.disabled = true; });
	    try {
	      const { isSuperAdmin, permissions } = readPermissionCheckboxes(group);
	      await invokeManageUsers({ action: "set_role", userId, isSuperAdmin, permissions });
	      showAdminToast("success", "Permisos actualizados", "Los nuevos permisos ya están activos.");
	      await loadAdminRoles();
	    } catch (error) {
	      previousState.forEach(({ input, checked, disabled }) => { input.checked = checked; input.disabled = disabled; });
	      showAdminToast("error", "No se pudieron actualizar los permisos", error?.message || "Intenta nuevamente.");
	    }
	  });

	  adminRolesList?.addEventListener("change", async function (event) {
	    const nameInput = event.target.closest(".admin-role-name-input");
	    if (!nameInput) return;
	    const userId = nameInput.dataset.roleUserId;
	    const nombre = nameInput.value.trim();
	    nameInput.disabled = true;
	    try {
	      await invokeManageUsers({ action: "set_name", userId, nombre });
	      const cached = adminRolesCache.find((entry) => entry.userId === userId);
	      if (cached) cached.nombre = nombre;
	      showAdminToast("success", "Nombre actualizado", "El nombre se guardó correctamente.");
	    } catch (error) {
	      showAdminToast("error", "No se pudo guardar el nombre", error?.message || "Intenta nuevamente.");
	    } finally {
	      nameInput.disabled = false;
	    }
	  });

	  adminRolesList?.addEventListener("click", async function (event) {
	    const resetButton = event.target.closest("[data-password-reset]");
	    if (resetButton) {
	      const email = resetButton.dataset.roleUserEmail || "esta cuenta";
	      resetButton.disabled = true;
	      try {
	        await invokeManageUsers({
	          action: "send_password_reset",
	          userId: resetButton.dataset.roleUserId
	        });
	        showAdminToast("success", "Correo enviado", `Enviamos a ${email} un enlace seguro para cambiar la contraseña.`);
	      } catch (error) {
	        showAdminToast("error", "No se pudo enviar el enlace", error?.message || "Intenta nuevamente.");
	      } finally {
	        resetButton.disabled = false;
	      }
	      return;
	    }

	    const button = event.target.closest("[data-access-action]");
	    if (!button) return;
	    const isRevoke = button.dataset.accessAction === "revoke";
	    if (isRevoke && !window.confirm("¿Revocar completamente el acceso de este usuario?")) return;
	    button.disabled = true;
	    try {
	      await invokeManageUsers({
	        action: button.dataset.accessAction,
	        userId: button.dataset.roleUserId
	      });
	      await loadAdminRoles();
	      showAdminToast("success", isRevoke ? "Acceso revocado" : "Acceso restaurado", isRevoke ? "La cuenta quedó bloqueada." : "La cuenta recuperó los permisos que tenía antes.");
	    } catch (error) {
	      button.disabled = false;
	      showAdminToast("error", "No se pudo actualizar el acceso", error?.message || "Intenta nuevamente.");
	    }
	  });

	  adminInviteUserForm?.addEventListener("submit", async function (event) {
	    event.preventDefault();
	    const button = this.querySelector('button[type="submit"]');
	    if (button) button.disabled = true;
	    try {
	      const { isSuperAdmin, permissions } = readPermissionCheckboxes(this);
	      const nombre = document.getElementById("adminInviteNombre")?.value || "";
	      await invokeManageUsers({ action: "invite", email: adminInviteEmail?.value || "", nombre, isSuperAdmin, permissions });
	      this.reset();
	      await loadAdminRoles();
	      showAdminToast("success", "Usuario creado", "La invitación fue enviada por correo.");
	      window.McpFormDirty?.markSaved(this);
	    } catch (error) {
	      showAdminToast("error", "No se pudo crear el usuario", error?.message || "Intenta nuevamente.");
	      window.McpFormDirty?.markFailed(this);
	    } finally {
	      if (window.McpFormDirty) window.McpFormDirty.sync(this);
	      else if (button) button.disabled = false;
	    }
	  });

	  adminCurrentEmailForm?.addEventListener("submit", async function (event) {
	    event.preventDefault();
	    const button = this.querySelector('button[type="submit"]');
	    if (!window.confirm("¿Cambiar el correo de acceso del Super Admin?")) {
	      window.setTimeout(() => window.McpFormDirty?.markFailed(this), 0);
	      return;
	    }
	    if (button) button.disabled = true;
	    try {
	      await invokeManageUsers({ action: "change_my_email", email: adminCurrentEmail?.value || "" });
	      await loadAdminRoles();
	      showAdminToast("success", "Correo actualizado", "Desde ahora debes iniciar sesión con el nuevo correo.");
	      window.McpFormDirty?.markSaved(this);
	    } catch (error) {
	      showAdminToast("error", "No se pudo cambiar el correo", error?.message || "Intenta nuevamente.");
	      window.McpFormDirty?.markFailed(this);
	    } finally {
	      if (window.McpFormDirty) window.McpFormDirty.sync(this);
	      else if (button) button.disabled = false;
	    }
	  });

	  adminRefreshRoles?.addEventListener("click", async function () {
	    this.disabled = true;
	    try {
	      await loadAdminRoles();
	      showAdminToast("success", "Roles actualizados", "La lista de accesos está al día.");
	    } catch (error) {
	      showAdminToast("error", "No se pudieron cargar los roles", error?.message || "Intenta nuevamente.");
	    } finally {
	      this.disabled = false;
	    }
	  });

	  async function unlockAdminPanel() {
	    let access;
	    try {
	      access = await getCurrentAdminRole();
	      await window.McpSocialAuth?.authorizeReturnedUser(getAdminSupabaseClient(), access);
	      // Role-based access (Roles y permisos): same permissions as the app.
	      const perms = await window.McpAdminPerms.load(getAdminSupabaseClient(), access);
	      access.roleName = perms.roleName;
	      access.modulePermissions = perms.modulePermissions;
	      if (!window.McpAdminPerms.hasAdminModule()) {
	        window.location.href = "dashboard.html";
	        return false;
	      }
	      // The devotional workspace still reads these two flags: derive them from the role.
	      const can = window.McpAdminPerms.can;
	      access.permissions = Array.from(new Set([
	        ...access.permissions.filter((p) => p !== "editor" && p !== "reviewer"),
	        ...(can("devotionals", "create") || can("devotionals", "edit") ? ["editor"] : []),
	        ...(can("devotionals", "publish") ? ["reviewer"] : []),
	      ]));
	    } catch (error) {
	      showAdminMsg(adminLoginMsg, error.message, false);
	      return false;
	    }

	    if (adminLoginCard) adminLoginCard.style.display = "none";
	    if (adminDashboard) adminDashboard.style.display = "block";
	    document.body.classList.remove("admin-locked");
	    document.body.classList.add("admin-unlocked");
	    document.body.dataset.adminRole = access.is_super_admin ? "super_admin" : access.permissions.join(",");
	    window.McpAdminPerms.applyTabs();
	    const can = window.McpAdminPerms.can;
	    Promise.all([
	      loadAdminContent(),
	      access.is_super_admin ? loadAdminRoles() : null,
	      can("devotionals", "view") ? window.initDevocionalesAdmin?.(access) : null,
	      window.initPromoBannerAdmin?.(access),
	      window.initRecipientsAdmin?.(access),
	      window.initCommunityAdmin?.(access),
	      access.is_super_admin ? window.initRolesAdmin?.(access) : null,
	    ]).catch((error) => {
	      console.error(error);
	      showAdminMsg(adminLoginMsg, "No se pudo cargar el contenido del admin.", false);
	    });
	    return true;
	  }

	  async function requireActiveSessionForPasskey() {
	    if (await hasPrivateAccessGranted()) return true;
	    showAdminMsg(adminLoginMsg, "Por seguridad, primero entra con email y contrasena en este dispositivo.", false);
	    adminAccessEmail?.focus();
	    return false;
	  }

	  async function validateAdminPassword() {
	    const email = adminAccessEmail?.value.trim() || "";
	    const password = adminAccessCode?.value || "";

	    if (!email || !password) {
	      showAdminMsg(adminLoginMsg, "Escribe tu email y contraseña.", false);
	      (!email ? adminAccessEmail : adminAccessCode)?.focus();
	      return false;
	    }

	    const client = getAdminSupabaseClient();
	    const { error } = await client.auth.signInWithPassword({ email, password });

	    if (error) {
	      showAdminMsg(adminLoginMsg, "Login incorrecto o usuario no autorizado.", false);
	      adminAccessCode.value = "";
	      adminAccessCode?.focus();
	      return false;
	    }

	    return true;
	  }

	  async function sendAdminPasswordReset() {
	    const email = adminAccessEmail?.value.trim() || "";

	    if (!email) {
	      showAdminMsg(adminLoginMsg, "Escribe tu email para enviarte el enlace.", false);
	      adminAccessEmail?.focus();
	      return;
	    }

	    const client = getAdminSupabaseClient();
	    const { error } = await client.auth.resetPasswordForEmail(email, {
	      redirectTo: getResetPasswordRedirectUrl()
	    });

	    if (error) {
	      showAdminMsg(adminLoginMsg, "No se pudo enviar el correo de recuperación.", false);
	      return;
	    }

	    showAdminMsg(adminLoginMsg, "Te enviamos un enlace para cambiar tu contraseña.", true);
	  }

	  adminLoginBtn?.addEventListener("click", async function () {
	    if (!await validateAdminPassword()) return;
	    await unlockAdminPanel();
	  });

	  const startAdminSocialLogin = (provider, button) => {
	    window.McpSocialAuth?.signIn(getAdminSupabaseClient(), provider, button, (message) => showAdminMsg(adminLoginMsg, message, false));
	  };
	  adminLoginAppleBtn?.addEventListener("click", () => startAdminSocialLogin("apple", adminLoginAppleBtn));
	  adminLoginGoogleBtn?.addEventListener("click", () => startAdminSocialLogin("google", adminLoginGoogleBtn));

	  adminCancelBtn?.addEventListener("click", function () {
	    window.location.href = "index.html";
	  });

	  adminForgotPasswordBtn?.addEventListener("click", sendAdminPasswordReset);

	  adminEnrollPasskeyBtn?.addEventListener("click", async function () {
	    try {
	      if (!window.McpPasskeyAuth) {
	        showAdminMsg(adminLoginMsg, "Face ID/huella no esta disponible en este navegador.", false);
	        return;
	      }

	      if (!await validateAdminPassword()) return;
	      await window.McpPasskeyAuth.enroll(adminAccessEmail?.value || "");
	      showAdminMsg(adminLoginMsg, "Face ID/huella activado en este dispositivo.", true);
	      await unlockAdminPanel();
	    } catch (error) {
	      console.error(error);
	      showAdminMsg(adminLoginMsg, error?.message || "No se pudo activar Face ID/huella.", false);
	    }
	  });

	  adminUsePasskeyBtn?.addEventListener("click", async function () {
	    try {
	      if (!window.McpPasskeyAuth) {
	        showAdminMsg(adminLoginMsg, "Face ID/huella no esta disponible en este navegador.", false);
	        return;
	      }

	      if (!await requireActiveSessionForPasskey()) return;
	      await window.McpPasskeyAuth.verify();
	      await unlockAdminPanel();
	    } catch (error) {
	      console.error(error);
	      showAdminMsg(adminLoginMsg, error?.message || "No se pudo verificar Face ID/huella.", false);
	    }
	  });

	  document.getElementById("adminShareJoinLink")?.addEventListener("click", async function () {
	    const joinLink = `${window.location.origin}${window.location.pathname.replace(/admin\.html$/, "index.html")}?form=unirse`;

	    if (navigator.share) {
	      try {
	        await navigator.share({
	          title: "Únete a Mujeres con Propósito",
	          text: "Completa tu registro con este link:",
	          url: joinLink
	        });
	        return;
	      } catch (error) {
	        if (error?.name === "AbortError") return;
	      }
	    }

	    try {
	      await navigator.clipboard.writeText(joinLink);
	      showAdminToast("success", "Link copiado", "Pégalo donde quieras enviarlo (WhatsApp, correo, etc).");
	    } catch (error) {
	      window.prompt("Copia este link para compartir el formulario:", joinLink);
	    }
	  });

	  adminLogoutBtn?.addEventListener("click", async function () {
	    const client = getAdminSupabaseClient();
	    await client.auth.signOut();
	    if (adminDashboard) adminDashboard.style.display = "none";
	    if (adminLoginCard) adminLoginCard.style.display = "";
	    document.body.classList.remove("admin-unlocked");
	    document.body.classList.add("admin-locked");
	    if (adminAccessCode) adminAccessCode.value = "";
	    adminAccessEmail?.focus();
	  });

  adminAccessCode?.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      adminLoginBtn?.click();
    }
  });

  adminAccessEmail?.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      adminAccessCode?.focus();
    }
  });

  if (adminLoginCard && adminDashboard) {
	    hasPrivateAccessGranted().then(async (hasSession) => {
      if (!hasSession) {
	        window.McpSocialAuth?.clearPending();
        adminAccessEmail?.focus();
        return;
      }

	      await unlockAdminPanel();
	    }).finally(() => document.body.classList.remove("auth-pending"));
  }

  document.querySelectorAll(".admin-tab").forEach((tab) => {
    tab.addEventListener("click", function () {
      const target = this.dataset.adminTab;
      document.querySelectorAll(".admin-tab").forEach((btn) => btn.classList.remove("active"));
      document.querySelectorAll(".admin-tab-panel").forEach((panel) => panel.classList.remove("active"));
      this.classList.add("active");
      document.getElementById(`admin-${target}`)?.classList.add("active");
    });
  });

  // Accesos contextuales desde Mi Tienda Solidaria: los destinos siguen usando
  // los paneles centrales de usuarios y roles, sin montar una segunda interfaz.
  const abrirPanelPorHash = () => {
    const destino = decodeURIComponent((location.hash || "").slice(1));
    if (!["roles", "permisos"].includes(destino)) return;
    document.querySelector(`.admin-tab[data-admin-tab="${destino}"]`)?.click();
  };
  window.addEventListener("hashchange", abrirPanelPorHash);
  if (location.hash) setTimeout(abrirPanelPorHash, 0);

  document.querySelectorAll(".admin-stat-link").forEach((link) => {
    link.addEventListener("click", () => {
      const target = link.dataset.statTab;
      document.querySelector(`.admin-tab[data-admin-tab="${target}"]`)?.click();
      document.querySelector(".admin-tabs")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });

  const adminEventoFrecuencia = document.getElementById("adminEventoFrecuencia");
  const adminEventoDias = document.getElementById("adminEventoDias");
  const adminEventoHora = document.getElementById("adminEventoHora");
  const adminEventoMinutos = document.getElementById("adminEventoMinutos");
  if (adminEventoHora && !adminEventoHora.options.length) {
    adminEventoHora.innerHTML = getHourOptions("19");
  }
  updateScheduleDaysVisibility(adminEventoFrecuencia, adminEventoDias);
  adminEventoFrecuencia?.addEventListener("change", () => {
    updateScheduleDaysVisibility(adminEventoFrecuencia, adminEventoDias);
  });

  function getAdminEventScheduleFromForm() {
    const frequency = adminEventoFrecuencia?.value || "diario";
    const days = Array.from(adminEventoDias?.querySelectorAll("input[type='checkbox']:checked") || [])
      .map((checkbox) => checkbox.value);
    const time = combineTimeParts(adminEventoHora?.value || "", adminEventoMinutos?.value || "00");
    return buildEventSchedule({ frequency, days, time });
  }

  function wireSimpleAdminModal(openBtn, overlay, closeBtn, onOpen) {
    if (!overlay) return () => {};
    const close = () => {
      overlay.hidden = true;
      document.body.style.overflow = "";
    };
    openBtn?.addEventListener("click", () => {
      onOpen?.();
      overlay.hidden = false;
      document.body.style.overflow = "hidden";
    });
    closeBtn?.addEventListener("click", close);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !overlay.hidden) close(); });
    return close;
  }

  const closeAdminEventoModal = wireSimpleAdminModal(
    document.getElementById("adminEventoOpen"),
    document.getElementById("adminEventoOverlay"),
    document.getElementById("adminEventoClose")
  );

  function wireImageDropzone(dropzone, input, previewImg, onChange) {
    if (!dropzone || !input) return { update: () => {}, clear: () => {} };
    let objectUrl = null;
    function update() {
      const file = input.files?.[0] || null;
      if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
      if (file && previewImg) {
        objectUrl = URL.createObjectURL(file);
        previewImg.src = objectUrl;
        previewImg.hidden = false;
        dropzone.classList.add("has-image");
      } else if (previewImg) {
        previewImg.hidden = true;
        previewImg.removeAttribute("src");
        dropzone.classList.remove("has-image");
      }
      onChange?.(file);
    }
    function clear() {
      input.value = "";
      update();
    }
    // The dropzone sits inside a <label>: without preventDefault the label also
    // activates the input, and Safari opens a second file dialog that discards
    // the photo picked in the first one.
    dropzone.addEventListener("click", (event) => {
      if (event.target === input) return;
      event.preventDefault();
      input.click();
    });
    input.addEventListener("change", update);
    ["dragenter", "dragover"].forEach((evt) => dropzone.addEventListener(evt, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-dragover");
    }));
    ["dragleave", "dragend"].forEach((evt) => dropzone.addEventListener(evt, () => {
      dropzone.classList.remove("is-dragover");
    }));
    dropzone.addEventListener("drop", (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-dragover");
      if (event.dataTransfer?.files?.length) {
        input.files = event.dataTransfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    return { update, clear };
  }

  const eventoIconoPreview = wireImageDropzone(
    document.getElementById("adminEventoIconoDropzone"),
    document.getElementById("adminEventoIconoFoto"),
    document.getElementById("adminEventoIconoPreviewImg"),
    (file) => {
      const label = document.getElementById("adminEventoIconoFileName");
      if (label) label.textContent = file ? file.name : "";
    }
  );
  function updateEventoIconoFileName() { eventoIconoPreview.clear(); }

  document.querySelectorAll("#adminEventForm .admin-event-icon-options [data-event-icon]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById("adminEventoIcono");
      if (input) input.value = button.getAttribute("data-event-icon") || "";
      document.querySelectorAll("#adminEventForm .admin-event-icon-options [data-event-icon]").forEach((item) => item.classList.toggle("is-active", item === button));
    });
  });

  document.querySelectorAll("[data-evt-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const ordenInput = document.getElementById("adminEventoOrden");
      if (!ordenInput) return;
      const step = Number(button.dataset.evtStep || 1);
      ordenInput.value = Math.max(1, (Number(ordenInput.value) || 1) + step);
    });
  });

  document.getElementById("adminEventoCancel")?.addEventListener("click", () => {
    document.getElementById("adminEventForm")?.reset();
    updateScheduleDaysVisibility(adminEventoFrecuencia, adminEventoDias);
    updateEventoIconoFileName();
    closeAdminEventoModal();
  });

  document.getElementById("adminEventForm")?.addEventListener("submit", async function (event) {
    event.preventDefault();
    const msg = document.getElementById("adminEventoMsg");
    const iconFile = document.getElementById("adminEventoIconoFoto")?.files?.[0];

    try {
      if (iconFile) showAdminMsg(msg, "Optimizando y subiendo imagen...", true, true);
      const icono = iconFile
        ? await uploadImageToSupabaseBucket(iconFile, "mcp930-images", "eventos")
        : document.getElementById("adminEventoIcono")?.value || "✦";

      await window.mcpSaveEvento({
        icono,
        titulo: document.getElementById("adminEventoTitulo")?.value || "",
        horario: getAdminEventScheduleFromForm(),
        link: document.getElementById("adminEventoLink")?.value || "",
        activa: document.getElementById("adminEventoActiva")?.checked !== false,
        orden: document.getElementById("adminEventoOrden")?.value || 1,
        zona_horaria: document.getElementById("adminEventoZona")?.value || "Europe/Luxembourg",
        notificar: document.getElementById("adminEventoNotificar")?.checked !== false,
        comunidad: document.getElementById("adminEventoComunidad")?.value || null
	      });

	      this.reset();
	      updateScheduleDaysVisibility(adminEventoFrecuencia, adminEventoDias);
	      updateEventoIconoFileName();
	      showAdminMsg(msg, "Evento guardado correctamente.", true);
	      closeAdminEventoModal();
	      await loadAdminContent();
	    } catch (error) {
      console.error(error);
      const detail = error?.message ? ` ${error.message}` : "";
      showAdminMsg(msg, `No se pudo guardar el evento.${detail}`, false);
    }
  });

  const closeAdminDestacadaModal = wireSimpleAdminModal(
    document.getElementById("adminDestacadaOpen"),
    document.getElementById("adminDestacadaOverlay"),
    document.getElementById("adminDestacadaClose")
  );

  const destacadaFotoPreview = wireImageDropzone(
    document.getElementById("adminDestacadaDropzone"),
    document.getElementById("adminDestacadaFoto"),
    document.getElementById("adminDestacadaPreviewImg")
  );

  document.getElementById("adminDestacadaCancel")?.addEventListener("click", () => {
    document.getElementById("adminDestacadaForm")?.reset();
    destacadaFotoPreview.clear();
    closeAdminDestacadaModal();
  });

  document.getElementById("adminDestacadaForm")?.addEventListener("submit", async function (event) {
    event.preventDefault();
    const msg = document.getElementById("adminDestacadaMsg");
    const file = document.getElementById("adminDestacadaFoto")?.files?.[0];
    if (!file) { showAdminMsg(msg, "Selecciona una foto.", false); return; }

    try {
      showAdminMsg(msg, "Optimizando y subiendo imagen...", true, true);
      await window.mcpUploadDestacada({
        file,
        nombre: document.getElementById("adminDestacadaNombre")?.value || "",
        titulo: document.getElementById("adminDestacadaTitulo")?.value || "",
        orden: document.getElementById("adminDestacadaOrden")?.value || 1
      });

	      this.reset();
	      destacadaFotoPreview.clear();
	      showAdminMsg(msg, "Destacada subida correctamente.", true);
	      closeAdminDestacadaModal();
	      await loadAdminContent();
	    } catch (error) {
      console.error(error);
      showAdminMsg(msg, "No se pudo subir la destacada. Revisa Supabase Storage.", false);
    }
  });

  document.getElementById("adminGaleriaCategoria")?.addEventListener("change", function () {
    populateAdminGalleryEventOptions();
    const eventSelect = document.getElementById("adminGaleriaEventoSelect");
    const eventInput = document.getElementById("adminGaleriaTexto");
    if (eventSelect) eventSelect.value = "";
    if (eventInput) eventInput.value = "";
  });

  document.getElementById("adminGaleriaEventoSelect")?.addEventListener("change", function () {
    const eventInput = document.getElementById("adminGaleriaTexto");
    if (eventInput && this.value) eventInput.value = this.value;
  });

  document.getElementById("adminGaleriaNewCategoryToggle")?.addEventListener("click", () => {
    const eventSelect = document.getElementById("adminGaleriaEventoSelect");
    const eventInput = document.getElementById("adminGaleriaTexto");
    if (eventSelect) eventSelect.value = "";
    if (eventInput) { eventInput.value = ""; eventInput.focus(); }
  });

  let galleryPendingFiles = [];
  const galleryThumbUrls = new Map();

  function renderGalleryThumbs() {
    const grid = document.getElementById("adminGaleriaThumbs");
    const head = document.getElementById("adminGaleriaThumbsHead");
    const count = document.getElementById("adminGaleriaThumbsCount");
    const pendingCount = document.getElementById("adminGaleriaPendingCount");
    if (!grid || !head || !count) return;
    if (pendingCount) {
      pendingCount.value = String(galleryPendingFiles.length);
      pendingCount.dispatchEvent(new Event("input", { bubbles: true }));
    }
    head.hidden = galleryPendingFiles.length === 0;
    grid.hidden = galleryPendingFiles.length === 0;
    count.textContent = String(galleryPendingFiles.length);
    grid.innerHTML = galleryPendingFiles.map((file, index) => {
      let url = galleryThumbUrls.get(file);
      if (!url) { url = URL.createObjectURL(file); galleryThumbUrls.set(file, url); }
      return `<div class="admin-gallery-thumb" data-gallery-thumb-index="${index}"><img src="${url}" alt="" /><button type="button" class="admin-gallery-thumb-remove" data-gallery-thumb-remove="${index}" aria-label="Quitar foto">×</button></div>`;
    }).join("") + `<div class="admin-gallery-thumb-add" id="adminGaleriaAddMore"><i class="fa-solid fa-plus" aria-hidden="true"></i>Agregar más fotos</div>`;
  }

  function resetGalleryPendingFiles() {
    galleryThumbUrls.forEach((url) => URL.revokeObjectURL(url));
    galleryThumbUrls.clear();
    galleryPendingFiles = [];
    renderGalleryThumbs();
  }

  function addGalleryFiles(fileList) {
    Array.from(fileList || []).forEach((file) => {
      if (file.type.startsWith("image/")) galleryPendingFiles.push(file);
    });
    renderGalleryThumbs();
  }

  const galleryDropzone = document.getElementById("adminGaleriaDropzone");
  const galleryFileInput = document.getElementById("adminGaleriaFoto");
  galleryDropzone?.addEventListener("click", () => galleryFileInput?.click());
  galleryFileInput?.addEventListener("change", () => {
    addGalleryFiles(galleryFileInput.files);
    galleryFileInput.value = "";
  });
  ["dragenter", "dragover"].forEach((evt) => galleryDropzone?.addEventListener(evt, (event) => {
    event.preventDefault();
    galleryDropzone.classList.add("is-dragover");
  }));
  ["dragleave", "dragend"].forEach((evt) => galleryDropzone?.addEventListener(evt, () => {
    galleryDropzone.classList.remove("is-dragover");
  }));
  galleryDropzone?.addEventListener("drop", (event) => {
    event.preventDefault();
    galleryDropzone.classList.remove("is-dragover");
    addGalleryFiles(event.dataTransfer?.files);
  });

  document.getElementById("adminGaleriaThumbs")?.addEventListener("click", (event) => {
    if (event.target.closest("#adminGaleriaAddMore")) { galleryFileInput?.click(); return; }
    const removeBtn = event.target.closest("[data-gallery-thumb-remove]");
    if (!removeBtn) return;
    const index = Number(removeBtn.dataset.galleryThumbRemove);
    const [removed] = galleryPendingFiles.splice(index, 1);
    if (removed && galleryThumbUrls.has(removed)) { URL.revokeObjectURL(galleryThumbUrls.get(removed)); galleryThumbUrls.delete(removed); }
    renderGalleryThumbs();
  });

  document.getElementById("adminGaleriaClearAll")?.addEventListener("click", resetGalleryPendingFiles);

  const closeAdminGaleriaModal = wireSimpleAdminModal(
    document.getElementById("adminGaleriaOpen"),
    document.getElementById("adminGaleriaOverlay"),
    document.getElementById("adminGaleriaClose"),
    () => { document.getElementById("adminGaleriaForm")?.reset(); resetGalleryPendingFiles(); populateAdminGalleryEventOptions(); }
  );

  document.getElementById("adminGaleriaForm")?.addEventListener("submit", async function (event) {
    event.preventDefault();
    const msg = document.getElementById("adminGaleriaMsg");
    const files = galleryPendingFiles;
    const community = document.getElementById("adminGaleriaCategoria")?.value || "usa";
    const selectedEvent = document.getElementById("adminGaleriaEventoSelect")?.value || "";
    const typedEvent = document.getElementById("adminGaleriaTexto")?.value || "";
    const eventTitle = getCanonicalGalleryEventTitle(community, selectedEvent || typedEvent);
    const baseOrden = getNextGalleryOrder(community, eventTitle);
    const markPortada = document.getElementById("adminGaleriaPortada")?.checked || false;

    if (!files.length) {
      showAdminMsg(msg, "Selecciona al menos una foto.", false);
      return;
    }

    try {
      for (let i = 0; i < files.length; i++) {
        showAdminMsg(
          msg,
          files.length > 1 ? `Subiendo foto ${i + 1} de ${files.length}...` : "Optimizando y subiendo imagen...",
          true,
          true
        );
        await window.mcpUploadGaleria({
          file: files[i],
          categoria: community,
          texto: eventTitle,
          orden: baseOrden + i,
          portada: markPortada && i === 0
        });
      }

	      this.reset();
	      resetGalleryPendingFiles();
	      populateAdminGalleryEventOptions();
	      showAdminMsg(msg, files.length > 1 ? `${files.length} fotos subidas correctamente.` : "Foto subida correctamente.", true);
	      closeAdminGaleriaModal();
	      await loadAdminContent();
	    } catch (error) {
      console.error(error);
      showAdminMsg(msg, "No se pudo subir la foto. Revisa Supabase Storage.", false);
    }
	  });
	  document.getElementById("adminEventosList")?.addEventListener("click", handleAdminListAction);
	  document.getElementById("adminDestacadasList")?.addEventListener("click", handleAdminListAction);
	  document.getElementById("adminGaleriaList")?.addEventListener("click", handleAdminListAction);
	  document.getElementById("adminYoutubeList")?.addEventListener("click", handleAdminListAction);

	  initAdminDragReorder(document.getElementById("adminEventosList"), {
	    onReorder: (orderedIds) => persistAdminOrder("eventos", orderedIds)
	  });
	  initAdminDragReorder(document.getElementById("adminDestacadasList"), {
	    onReorder: (orderedIds) => persistAdminOrder("destacadas", orderedIds)
	  });
	  initAdminDragReorder(document.getElementById("adminGaleriaList"), {
	    onReorder: (orderedIds, meta) => {
	      if (meta?.isCategory) {
	        if (meta.communityKey) persistGalleryCategoryOrder(meta.communityKey, orderedIds);
	      } else {
	        persistAdminOrder("galeria", orderedIds);
	      }
	    }
	  });
	  initAdminDragReorder(document.getElementById("adminYoutubeList"), {
	    onReorder: (orderedIds) => persistAdminOrder("youtube", orderedIds)
	  });

	  function resetYoutubeFormExtras() {
	    const chipsWrap = document.getElementById("adminYoutubeChips");
	    const etiquetaField = document.getElementById("adminYoutubeEtiqueta");
	    if (etiquetaField) etiquetaField.value = "Conferencia";
	    chipsWrap?.querySelectorAll(".admin-yt-chip").forEach((chip) => {
	      chip.classList.toggle("is-active", chip.dataset.etiqueta === "Conferencia");
	    });
	    updateYoutubePreview();
	  }

	  function updateYoutubePreview() {
	    const link = document.getElementById("adminYoutubeLink")?.value || "";
	    const titulo = document.getElementById("adminYoutubeTitulo")?.value || "";
	    const subtitulo = document.getElementById("adminYoutubeSubtitulo")?.value || "";
	    const etiqueta = document.getElementById("adminYoutubeEtiqueta")?.value || "Conferencia";
	    const orden = document.getElementById("adminYoutubeOrden")?.value || 1;

	    const thumb = document.getElementById("adminYoutubePreviewThumb");
	    const img = document.getElementById("adminYoutubePreviewImg");
	    const videoId = extractYouTubeVideoId(link);
	    if (thumb && img) {
	      if (videoId) {
	        img.src = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
	        thumb.classList.add("has-video");
	      } else {
	        img.removeAttribute("src");
	        thumb.classList.remove("has-video");
	      }
	    }

	    const tagEl = document.getElementById("adminYoutubePreviewTag");
	    if (tagEl) tagEl.textContent = etiqueta;

	    const ordenEl = document.getElementById("adminYoutubePreviewOrden");
	    if (ordenEl) ordenEl.textContent = `Orden #${orden || 1}`;

	    const tituloEl = document.getElementById("adminYoutubePreviewTitle");
	    if (tituloEl) tituloEl.textContent = titulo.trim() || "Tu título aparecerá aquí";

	    const subtituloEl = document.getElementById("adminYoutubePreviewSubtitle");
	    if (subtituloEl) subtituloEl.textContent = subtitulo.trim() || "Subtítulo";
	  }

	  ["adminYoutubeLink", "adminYoutubeTitulo", "adminYoutubeSubtitulo", "adminYoutubeOrden"].forEach((id) => {
	    document.getElementById(id)?.addEventListener("input", updateYoutubePreview);
	  });

	  document.getElementById("adminYoutubeChips")?.addEventListener("click", (event) => {
	    const chip = event.target.closest(".admin-yt-chip");
	    if (!chip) return;
	    document.querySelectorAll("#adminYoutubeChips .admin-yt-chip").forEach((el) => el.classList.remove("is-active"));
	    chip.classList.add("is-active");
	    const etiquetaField = document.getElementById("adminYoutubeEtiqueta");
	    if (etiquetaField) etiquetaField.value = chip.dataset.etiqueta || "Conferencia";
	    updateYoutubePreview();
	  });

	  document.querySelectorAll(".admin-yt-stepper-btn").forEach((button) => {
	    button.addEventListener("click", () => {
	      const ordenInput = document.getElementById("adminYoutubeOrden");
	      if (!ordenInput) return;
	      const step = Number(button.dataset.step || 1);
	      const next = Math.max(1, (Number(ordenInput.value) || 1) + step);
	      ordenInput.value = next;
	      updateYoutubePreview();
	    });
	  });

	  const closeAdminYoutubeModal = wireSimpleAdminModal(
	    document.getElementById("adminYoutubeOpen"),
	    document.getElementById("adminYoutubeOverlay"),
	    document.getElementById("adminYoutubeClose")
	  );

	  document.getElementById("adminYoutubeCancel")?.addEventListener("click", () => {
	    document.getElementById("adminYoutubeForm")?.reset();
	    resetYoutubeFormExtras();
	    closeAdminYoutubeModal();
	  });

	  updateYoutubePreview();

	  document.getElementById("adminYoutubeForm")?.addEventListener("submit", async function (event) {
	    event.preventDefault();
	    const msg = document.getElementById("adminYoutubeMsg");

	    try {
	      await window.mcpSaveYoutube({
	        link: document.getElementById("adminYoutubeLink")?.value || "",
	        titulo: document.getElementById("adminYoutubeTitulo")?.value || "",
	        subtitulo: document.getElementById("adminYoutubeSubtitulo")?.value || "",
	        etiqueta: document.getElementById("adminYoutubeEtiqueta")?.value || "Conferencia",
	        orden: document.getElementById("adminYoutubeOrden")?.value || 1
	      });

	      this.reset();
	      resetYoutubeFormExtras();
	      showAdminMsg(msg, "Video guardado correctamente.", true);
	      closeAdminYoutubeModal();
	      await loadAdminContent();
	    } catch (error) {
	      console.error(error);
	      const detail = error?.message ? ` ${error.message}` : "";
	      showAdminMsg(msg, `No se pudo guardar el video.${detail}`, false);
	    }
	  });
	  /* -----------------------------------------
     ADMIN PANEL SAFETY INIT
  ----------------------------------------- */
	  function showAdminSectionFromHash() {
	    const adminSection = document.getElementById("admin");
	    if (!adminSection) return;
	    const isAdminPage = document.body?.dataset.adminPage === "true";
	    adminSection.style.display = isAdminPage || window.location.hash === "#admin" ? "block" : "none";
	  }

  showAdminSectionFromHash();
  window.addEventListener("hashchange", showAdminSectionFromHash);
    /* -----------------------------------------
     SOUNDCLOUD MINI PLAYER
  ----------------------------------------- */
  function initSoundCloudPlayer(attempt = 0) {
    const iframe = document.getElementById("soundcloudWidget");
    const trackList = document.getElementById("scTrackList");
    // Limitar altura del listado (estilo Spotify compacto)
    const title = document.getElementById("scCurrentTitle");
    const playBtn = document.getElementById("scPlayBtn");
    const prevBtn = document.getElementById("scPrevBtn");
    const nextBtn = document.getElementById("scNextBtn");
    const progressTrack = document.getElementById("scProgressTrack");
    const progressFill = document.getElementById("scProgressFill");
    const timeCurrent = document.getElementById("scTimeCurrent");
    const timeTotal = document.getElementById("scTimeTotal");

    if (!iframe || !trackList || !title || !playBtn || !prevBtn || !nextBtn) return;

    function formatDuration(ms) {
      const totalSeconds = Math.max(0, Math.floor((ms || 0) / 1000));
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${minutes}:${String(seconds).padStart(2, "0")}`;
    }

    if (!window.SC?.Widget) {
      if (attempt < 20) {
        window.setTimeout(() => initSoundCloudPlayer(attempt + 1), 300);
        return;
      }

      title.textContent = "No se pudo conectar con SoundCloud";
      trackList.innerHTML = '<div class="sc-track-placeholder">Abre la playlist para escuchar los audios.</div>';
      playBtn.disabled = true;
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      return;
    }

    if (iframe.dataset.scInitialized === "true") return;
    iframe.dataset.scInitialized = "true";

    const widget = window.SC.Widget(iframe);
    let sounds = [];
    let current = 0;
    let playing = false;

    function updateTrackListViewport() {
      const isMobile = window.innerWidth <= 768;
      const maxVisibleTracks = isMobile ? 2 : 3;
      const estimatedRowHeight = isMobile ? 64 : 68;
      const hasScrollableList = sounds.length > maxVisibleTracks;

      trackList.style.paddingRight = hasScrollableList ? "6px" : "0";
      trackList.style.overflowY = hasScrollableList ? "auto" : "hidden";
      trackList.style.maxHeight = hasScrollableList
        ? `${maxVisibleTracks * estimatedRowHeight}px`
        : "none";

      trackList.classList.toggle("sc-list-scrollable", hasScrollableList);
      trackList.classList.toggle("sc-list-compact", !hasScrollableList);
    }

    function render() {
      updateTrackListViewport();
      trackList.innerHTML = sounds.length
        ? sounds.map((s, i) => `
            <div class="sc-track ${i === current ? "active" : ""}" data-i="${i}">
              <span class="sc-track-index">${i === current ? "▶" : String(i + 1).padStart(2, "0")}</span>
              <span class="sc-track-title">${escapeHtml(s.title)}</span>
              <span class="sc-track-duration">${formatDuration(s.duration)}</span>
            </div>
          `).join("")
        : `<div class="sc-track-placeholder">No se encontraron audios.</div>`;

      trackList.querySelectorAll(".sc-track").forEach(el => {
        el.onclick = () => {
          current = Number(el.dataset.i);
          widget.skip(current);
          widget.play();
        };
      });
    }

    const readyTimeout = window.setTimeout(() => {
      title.textContent = "SoundCloud tardó demasiado en responder";
      trackList.innerHTML = '<div class="sc-track-placeholder">Usa “Ver playlist” para escuchar los audios.</div>';
    }, 12000);

    function setProgress(ratio, currentMs, totalMs) {
      if (progressFill) progressFill.style.width = `${Math.min(100, Math.max(0, ratio * 100))}%`;
      if (timeCurrent) timeCurrent.textContent = formatDuration(currentMs);
      if (timeTotal) timeTotal.textContent = formatDuration(totalMs);
    }

    widget.bind(window.SC.Widget.Events.READY, () => {
      window.clearTimeout(readyTimeout);
      widget.getSounds(data => {
        sounds = Array.isArray(data) ? data : [];
        if (sounds.length) {
          title.textContent = sounds[0].title;
          setProgress(0, 0, sounds[0].duration);
        } else {
          title.textContent = "No hay audios disponibles";
        }
        render();
      });
    });

    const SC_PLAY_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
    const SC_PAUSE_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';

    widget.bind(window.SC.Widget.Events.PLAY, () => {
      playing = true;
      playBtn.innerHTML = SC_PAUSE_ICON;

      widget.getCurrentSound(s => {
        if (!s) return;
        title.textContent = s.title;
        const found = sounds.findIndex(x => x.id === s.id);
        if (found !== -1) current = found;
        setProgress(0, 0, s.duration);
        render();
      });
    });

    widget.bind(window.SC.Widget.Events.PAUSE, () => {
      playing = false;
      playBtn.innerHTML = SC_PLAY_ICON;
    });

    widget.bind(window.SC.Widget.Events.PLAY_PROGRESS, (progressData) => {
      const totalMs = sounds[current]?.duration || 0;
      const ratio = totalMs ? progressData.currentPosition / totalMs : 0;
      setProgress(ratio, progressData.currentPosition, totalMs);
    });

    widget.bind(window.SC.Widget.Events.FINISH, () => {
      setProgress(0, 0, sounds[current]?.duration || 0);
    });

    progressTrack?.addEventListener("click", (event) => {
      const totalMs = sounds[current]?.duration || 0;
      if (!totalMs) return;
      const rect = progressTrack.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      widget.seekTo(ratio * totalMs);
      setProgress(ratio, ratio * totalMs, totalMs);
    });

    playBtn.onclick = () => {
      playing ? widget.pause() : widget.play();
    };

    prevBtn.onclick = () => {
      if (!sounds.length) return;
      current = current > 0 ? current - 1 : sounds.length - 1;
      widget.skip(current);
      widget.play();
    };

    nextBtn.onclick = () => {
      if (!sounds.length) return;
      current = current < sounds.length - 1 ? current + 1 : 0;
      widget.skip(current);
      widget.play();
    };

    window.addEventListener("resize", () => {
      updateTrackListViewport();
    });
  }
/* -----------------------------------------
   ACCESO OCULTO: ADMIN + DASHBOARD
----------------------------------------- */
(function initHiddenPrivateAccess() {
  const ADMIN_URL = "admin.html";
  const footer = document.querySelector(".footer-bottom") || document.querySelector("footer");

  let footerTapCount = 0;
  let footerTapTimer = null;
  let holdTimer = null;
  let holdTriggered = false;
  let typedSequence = "";
  let sequenceTimer = null;
  const secretSequence = "mcpadmin";

  function openPrivateAccess() {
    window.location.href = ADMIN_URL;
  }

  function resetFooterTaps() {
    footerTapCount = 0;
    if (footerTapTimer) {
      clearTimeout(footerTapTimer);
      footerTapTimer = null;
    }
  }

  function startFooterHold() {
    holdTriggered = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdTriggered = true;
      resetFooterTaps();
      openPrivateAccess();
    }, 1400);
  }

  function stopFooterHold() {
    clearTimeout(holdTimer);
  }

  if (footer) {
    footer.addEventListener("click", () => {
      if (holdTriggered) {
        holdTriggered = false;
        return;
      }

      footerTapCount += 1;

      if (footerTapTimer) {
        clearTimeout(footerTapTimer);
      }

      footerTapTimer = setTimeout(() => {
        footerTapCount = 0;
      }, 1800);

      if (footerTapCount >= 3) {
        resetFooterTaps();
        openPrivateAccess();
      }
    });

    footer.addEventListener("mousedown", startFooterHold);
    footer.addEventListener("touchstart", startFooterHold, { passive: true });

    footer.addEventListener("mouseup", stopFooterHold);
    footer.addEventListener("mouseleave", stopFooterHold);
    footer.addEventListener("touchend", stopFooterHold);
    footer.addEventListener("touchcancel", stopFooterHold);

    footer.addEventListener("dblclick", (e) => {
      e.preventDefault();
      resetFooterTaps();
      openPrivateAccess();
    });

    footer.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      resetFooterTaps();
      openPrivateAccess();
    });
  }

  document.addEventListener("keydown", (e) => {
    const activeTag = document.activeElement?.tagName || "";
    const isTypingField = ["INPUT", "TEXTAREA", "SELECT"].includes(activeTag);
    if (isTypingField) return;

    if (e.key.length !== 1) return;

    typedSequence += e.key.toLowerCase();

    if (!secretSequence.startsWith(typedSequence)) {
      typedSequence = e.key.toLowerCase() === secretSequence[0] ? secretSequence[0] : "";
    }

    if (typedSequence === secretSequence) {
      typedSequence = "";
      openPrivateAccess();
      return;
    }

    clearTimeout(sequenceTimer);
    sequenceTimer = setTimeout(() => {
      typedSequence = "";
    }, 1800);
  });
})();

if (!isAdminPage) {
  const soundcloudSection = document.getElementById("soundcloud");
  if (soundcloudSection) {
    const loadSoundCloud = async () => {
      try {
        const iframe = document.getElementById("soundcloudWidget");
        if (iframe?.dataset.src && !iframe.getAttribute("src")) {
          iframe.src = iframe.dataset.src;
        }
        await window.McpScripts.load("https://w.soundcloud.com/player/api.js");
        initSoundCloudPlayer();
      } catch (error) {
        console.error(error);
        const title = document.getElementById("scCurrentTitle");
        if (title) title.textContent = "No se pudo conectar con SoundCloud";
      }
    };

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadSoundCloud();
      }, { rootMargin: "500px 0px" });
      observer.observe(soundcloudSection);
    } else {
      loadSoundCloud();
    }
  }
  loadDynamicContent();
}

/* -----------------------------------------
   FORMULARIO CONTACTO
----------------------------------------- */
const contactForm = document.getElementById("contactForm");

if (contactForm) {
  contactForm.addEventListener("submit", async function (e) {
    e.preventDefault();

    const btn = document.getElementById("cSubmitBtn");
    const msg = document.getElementById("contactMsg");

    if (!btn || !msg) return;

    btn.disabled = true;
    btn.textContent = "Enviando...";
    msg.textContent = "";
    msg.style.color = "";

    const payload = {
      action: "contact",
      nombre: document.getElementById("cNombre")?.value.trim() || "",
      email: document.getElementById("cEmail")?.value.trim() || "",
      mensaje: document.getElementById("cMensaje")?.value.trim() || ""
    };

    try {
      if (!hasSupabaseConfig()) {
        throw new Error("Supabase no está configurado.");
      }

      if (!contactTurnstileToken) {
        throw new Error("Por favor completa la verificación de seguridad antes de enviar.");
      }

      payload.turnstileToken = contactTurnstileToken;

      const result = await submitContactSecure(payload);
      window.mcpTrackAnalytics?.("generate_lead", { form_name: "contacto" });

      if (msg) {
        msg.textContent = result?.notificationSent === false
          ? "Mensaje recibido correctamente. La notificación por correo quedó pendiente."
          : "Mensaje enviado correctamente.";
        msg.style.color = result?.notificationSent === false ? "#9a6500" : "#2f8f4b";
      }

      if (contactForm) {
        contactForm.reset();
      }
    } catch (error) {
      console.error("Error enviando contacto:", error);
      if (msg) {
        msg.textContent = error.message === "Verificación de seguridad fallida."
          ? "No pudimos verificar que eres humano. Intenta de nuevo."
          : error.message === "Por favor completa la verificación de seguridad antes de enviar."
            ? error.message
            : "Ocurrió un error al enviar tu mensaje. Intenta de nuevo.";
        msg.style.color = "#b72e2e";
      }
    } finally {
      resetContactTurnstile();
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Enviar";
      }
    }
  });
}

});
