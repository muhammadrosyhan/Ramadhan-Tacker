const isSupabaseConfigured = 
  typeof SUPABASE_CONFIG !== 'undefined' && 
  !SUPABASE_CONFIG.URL.includes('GANTI-DENGAN');

const supabaseClient = isSupabaseConfigured
  ? window.supabase.createClient(SUPABASE_CONFIG.URL, SUPABASE_CONFIG.ANON_KEY)
  : null;

const LOCAL_PREVIEW_KEY = 'yaumiyah_ios_v4';
let currentUser = null;
let currentDay = 1;
let habitsCache = {};

const OUTER_CIRCUMFERENCE = 2 * Math.PI * 48; // 301.59
const INNER_CIRCUMFERENCE = 2 * Math.PI * 34; // 213.63

function getDefaultDayData(day) {
  return {
    ramadhan_day: day,
    puasa_tarawih: false,
    dzikir: false,
    sedekah: false,
    sahur: false,
    tilawah_pages: 0,
    custom_habits: []
  };
}

// === LIVE COUNTDOWN & JAM STATUS BAR ===
function startLiveCountdown() {
  const labelEl = document.getElementById('countdown-label');
  const timerEl = document.getElementById('countdown-timer');
  const clockEl = document.getElementById('ios-clock');

  function updateClock() {
    const now = new Date();
    
    // Jam Status Bar iOS (HH:MM)
    const nowH = String(now.getHours()).padStart(2, '0');
    const nowM = String(now.getMinutes()).padStart(2, '0');
    if (clockEl) clockEl.textContent = `${nowH}:${nowM}`;

    // Hitung mundur Imsak / Maghrib
    const target = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    if (currentMinutes >= 270 && currentMinutes < 1085) {
      labelEl.textContent = 'Menuju Maghrib';
      target.setHours(18, 5, 0, 0);
    } else {
      labelEl.textContent = 'Menuju Imsak';
      if (currentMinutes >= 1085) target.setDate(target.getDate() + 1);
      target.setHours(4, 30, 0, 0);
    }

    const diff = Math.max(0, Math.floor((target - now) / 1000));
    const hrs = String(Math.floor(diff / 3600)).padStart(2, '0');
    const mins = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
    const secs = String(diff % 60).padStart(2, '0');
    timerEl.textContent = `${hrs}:${mins}:${secs}`;
  }

  updateClock();
  setInterval(updateClock, 1000);
}

// Animasi halus Dynamic Island saat interaksi terjadi
function triggerIslandPulse() {
  const island = document.getElementById('dynamic-island');
  if (!island) return;
  island.classList.remove('island-pulse');
  void island.offsetWidth; // trigger reflow
  island.classList.add('island-pulse');
  setTimeout(() => island.classList.remove('island-pulse'), 450);
}

// === PENYIMPANAN DATA ===
async function loadData() {
  if (!isSupabaseConfigured || !currentUser) {
    const raw = localStorage.getItem(LOCAL_PREVIEW_KEY);
    habitsCache = raw ? JSON.parse(raw) : {};
    return;
  }

  const { data, error } = await supabaseClient
    .from('user_habits')
    .select('*')
    .eq('user_id', currentUser.id);

  if (!error && data) {
    habitsCache = {};
    data.forEach(row => { habitsCache[row.ramadhan_day] = row; });
  }
}

async function persistDay(day, dayData) {
  if (!isSupabaseConfigured || !currentUser) {
    localStorage.setItem(LOCAL_PREVIEW_KEY, JSON.stringify(habitsCache));
    return;
  }

  await supabaseClient.from('user_habits').upsert({
    user_id: currentUser.id,
    ramadhan_day: day,
    puasa_tarawih: dayData.puasa_tarawih,
    dzikir: dayData.dzikir,
    sedekah: dayData.sedekah,
    sahur: dayData.sahur,
    tilawah_pages: dayData.tilawah_pages,
    custom_habits: dayData.custom_habits,
    updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,ramadhan_day' });
}

function updateHabitState(day, mutatorFn) {
  if (!habitsCache[day]) {
    habitsCache[day] = getDefaultDayData(day);
  }
  mutatorFn(habitsCache[day]);
  triggerIslandPulse();
  renderUI();
  persistDay(day, habitsCache[day]);
}

// === UPDATE ACTIVITY RINGS (Bebas Bug Titik 0%) ===
function updateActivityRings(data) {
  const outerRing = document.getElementById('ring-outer');
  const innerRing = document.getElementById('ring-inner');

  // 1. Cincin Luar: 4 Ibadah Utama
  let ibadahDone = 0;
  if (data.puasa_tarawih) ibadahDone++;
  if (data.dzikir) ibadahDone++;
  if (data.sedekah) ibadahDone++;
  if (data.sahur) ibadahDone++;

  const outerRatio = ibadahDone / 4;
  outerRing.style.strokeDashoffset = OUTER_CIRCUMFERENCE * (1 - outerRatio);
  outerRing.style.opacity = ibadahDone > 0 ? '1' : '0';
  document.getElementById('legend-ibadah').textContent = `${ibadahDone} / 4 Selesai`;

  // 2. Cincin Dalam: Target Tilawah (20 Halaman)
  const pages = data.tilawah_pages || 0;
  const tilawahRatio = Math.min(1, pages / 20);
  innerRing.style.strokeDashoffset = INNER_CIRCUMFERENCE * (1 - tilawahRatio);
  innerRing.style.opacity = pages > 0 ? '1' : '0';
  document.getElementById('legend-tilawah').textContent = `${pages} / 20 Hal`;

  // 3. Persentase Gabungan
  const combinedPct = Math.round(((outerRatio + tilawahRatio) / 2) * 100);
  document.getElementById('ring-total-pct').textContent = `${combinedPct}%`;
}

// === RENDER KALENDER & DASHBOARD ===
function renderCalendar() {
  const strip = document.getElementById('calendar-strip');
  strip.innerHTML = '';

  for (let d = 1; d <= 30; d++) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `day-pill ${d === currentDay ? 'active' : ''}`;
    
    const dData = habitsCache[d];
    if (dData && (dData.puasa_tarawih || dData.tilawah_pages > 0 || dData.dzikir || dData.sedekah || dData.sahur)) {
      pill.classList.add('has-progress');
    }

    const paddedDay = String(d).padStart(2, '0');
    pill.innerHTML = `
      <span>Hari</span>
      <strong class="tabular-nums">${paddedDay}</strong>
      <span class="dot"></span>
    `;

    pill.addEventListener('click', () => {
      currentDay = d;
      renderUI();
    });

    strip.appendChild(pill);
  }
}

function renderUI() {
  renderCalendar();
  const data = habitsCache[currentDay] || getDefaultDayData(currentDay);
  const paddedDay = String(currentDay).padStart(2, '0');

  document.getElementById('active-day-label').textContent = `Hari ${paddedDay} / 30`;
  document.getElementById('date-display').textContent = `${currentDay} RAMADHAN 1448 H`;

  updateActivityRings(data);

  // 1. Kartu Puasa & Tarawih
  const amberCard = document.getElementById('card-puasa');
  const statusText = document.getElementById('status-puasa_tarawih');
  if (data.puasa_tarawih) {
    amberCard.classList.add('completed');
    statusText.textContent = 'Selesai Dicatat';
  } else {
    amberCard.classList.remove('completed');
    statusText.textContent = 'Ketuk Selesai';
  }

  // 2. Tilawah
  document.getElementById('tilawah-count').textContent = data.tilawah_pages;

  // 3. Sunnah Pills
  document.querySelectorAll('.sunnah-pill').forEach(btn => {
    const key = btn.dataset.habit;
    btn.classList.toggle('done', Boolean(data[key]));
  });

  // 4. Grouped Custom List
  const customList = document.getElementById('custom-habit-list');
  customList.innerHTML = '';
  (data.custom_habits || []).forEach((item, index) => {
    const li = document.createElement('li');
    
    const leftGroup = document.createElement('div');
    leftGroup.style.cssText = 'display:flex;align-items:center;gap:10px;cursor:pointer;';
    leftGroup.onclick = () => {
      updateHabitState(currentDay, d => {
        d.custom_habits[index].done = !d.custom_habits[index].done;
      });
    };

    const indicator = document.createElement('span');
    indicator.textContent = item.done ? '●' : '○';
    indicator.style.color = item.done ? 'var(--ios-sage)' : 'var(--text-tertiary)';

    const label = document.createElement('span');
    label.textContent = item.text;
    if (item.done) {
      label.style.textDecoration = 'line-through';
      label.style.color = 'var(--text-tertiary)';
    }

    leftGroup.appendChild(indicator);
    leftGroup.appendChild(label);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Hapus';
    delBtn.style.cssText = 'background:none;border:none;color:var(--text-tertiary);font-size:11px;cursor:pointer;';
    delBtn.onclick = () => {
      updateHabitState(currentDay, d => {
        d.custom_habits.splice(index, 1);
      });
    };

    li.appendChild(leftGroup);
    li.appendChild(delBtn);
    customList.appendChild(li);
  });

  if (window.lucide) window.lucide.createIcons();
}

// === BOTTOM SHEET RENDERERS ===
function openHeatmapSheet() {
  const sheet = document.getElementById('bottom-sheet');
  const area = document.getElementById('sheet-content-area');
  document.getElementById('sheet-title').textContent = 'Konsistensi 30 Hari';

  let totalPuasa = 0;
  let totalTilawah = 0;
  let gridHtml = '<div class="heatmap-grid">';

  for (let d = 1; d <= 30; d++) {
    const row = habitsCache[d];
    let score = 0;
    if (row) {
      if (row.puasa_tarawih) { score += 2; totalPuasa++; }
      if (row.tilawah_pages > 0) { score += 1; totalTilawah += row.tilawah_pages; }
      if (row.dzikir || row.sedekah || row.sahur) score += 1;
    }

    let lvlClass = '';
    if (score >= 4) lvlClass = 'lvl-3';
    else if (score >= 2) lvlClass = 'lvl-2';
    else if (score >= 1) lvlClass = 'lvl-1';

    gridHtml += `<div class="heat-cell ${lvlClass} tabular-nums">${d}</div>`;
  }
  gridHtml += '</div>';

  const summaryHtml = `
    <div class="sheet-stat-summary">
      <div class="stat-box">
        <strong class="tabular-nums">${totalPuasa} Hari</strong>
        <span>Puasa & Tarawih</span>
      </div>
      <div class="stat-box">
        <strong class="tabular-nums">${totalTilawah} Hal</strong>
        <span>Total Tilawah</span>
      </div>
      <div class="stat-box">
        <strong class="tabular-nums">${Math.floor(totalTilawah / 20)} Juz</strong>
        <span>Estimasi Khatam</span>
      </div>
    </div>
  `;

  area.innerHTML = gridHtml + summaryHtml;
  sheet.classList.remove('hidden');
}

function openPrivacySheet() {
  const sheet = document.getElementById('bottom-sheet');
  const area = document.getElementById('sheet-content-area');
  document.getElementById('sheet-title').textContent = 'Keamanan & Privasi';

  area.innerHTML = `
    <p style="font-size:13px;line-height:1.6;color:var(--text-secondary);margin-bottom:14px;">
      Seluruh catatan ibadah diisolasi menggunakan kebijakan <strong>Row-Level Security (RLS)</strong>. Hanya akun terautentikasi milikmu yang memiliki otorisasi baca dan tulis atas baris datamu sendiri.
    </p>
    <div class="sheet-stat-summary">
      <div class="stat-box">
        <strong>TLS 1.3</strong>
        <span>Enkripsi Jalur Data</span>
      </div>
      <div class="stat-box">
        <strong>RLS Active</strong>
        <span>Isolasi Database</span>
      </div>
    </div>
  `;
  sheet.classList.remove('hidden');
}

// === INISIALISASI EVENT ===
document.addEventListener('DOMContentLoaded', async () => {
  if (window.lucide) window.lucide.createIcons();
  startLiveCountdown();

  await loadData();
  renderUI();

  document.getElementById('card-puasa').addEventListener('click', () => {
    updateHabitState(currentDay, d => { d.puasa_tarawih = !d.puasa_tarawih; });
  });

  document.getElementById('btn-plus-page').addEventListener('click', () => {
    updateHabitState(currentDay, d => { d.tilawah_pages += 1; });
  });
  document.getElementById('btn-minus-page').addEventListener('click', () => {
    updateHabitState(currentDay, d => { if (d.tilawah_pages > 0) d.tilawah_pages -= 1; });
  });

  document.querySelectorAll('.sunnah-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.habit;
      updateHabitState(currentDay, d => { d[key] = !d[key]; });
    });
  });

  document.getElementById('custom-habit-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('custom-habit-input');
    const cleanText = input.value.trim();
    if (!cleanText) return;

    updateHabitState(currentDay, d => {
      if (!d.custom_habits) d.custom_habits = [];
      d.custom_habits.push({ text: cleanText, done: false });
    });
    input.value = '';
  });

  document.getElementById('btn-stats').addEventListener('click', openHeatmapSheet);
  document.getElementById('btn-info').addEventListener('click', openPrivacySheet);
  document.getElementById('close-sheet').addEventListener('click', () => {
    document.getElementById('bottom-sheet').classList.add('hidden');
  });

  document.getElementById('bottom-sheet').addEventListener('click', (e) => {
    if (e.target.id === 'bottom-sheet') {
      document.getElementById('bottom-sheet').classList.add('hidden');
    }
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    document.getElementById('auth-screen').classList.toggle('hidden');
  });
});