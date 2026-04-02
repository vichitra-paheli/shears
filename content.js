// Shears - Content Script
// Detects video elements and provides clipping overlay

(function () {
  if (window.__shearsLoaded) return;
  window.__shearsLoaded = true;

  const STATE = {
    videos: [],
    activeVideo: null,
    inPoint: 0,
    outPoint: 0,
    isRecording: false,
    recorder: null,
    chunks: [],
    clipCount: 0,
    overlay: null,
    prefix: 'clip',
    batchClips: [],
  };

  // ── Video Discovery ──────────────────────────────────────────────

  function discoverVideos() {
    const vids = Array.from(document.querySelectorAll('video'));
    document.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) {
        el.shadowRoot.querySelectorAll('video').forEach((v) => vids.push(v));
      }
    });
    STATE.videos = [...new Set(vids)].filter(
      (v) => v.src || v.querySelector('source')
    );
    return STATE.videos;
  }

  // ── Time Parsing / Formatting ────────────────────────────────────

  function formatTime(s) {
    if (!s || isNaN(s)) return '0:00.000';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const ms = Math.floor((s % 1) * 1000);
    return `${m}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  function parseTime(str) {
    str = str.trim();
    // m:ss.ms or m:ss
    const colonMatch = str.match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/);
    if (colonMatch) {
      const mins = parseInt(colonMatch[1], 10);
      const secs = parseInt(colonMatch[2], 10);
      const frac = colonMatch[3] ? parseFloat('0.' + colonMatch[3]) : 0;
      return mins * 60 + secs + frac;
    }
    // Plain seconds: 83.456 or 83
    const plainMatch = str.match(/^(\d+)(?:\.(\d+))?$/);
    if (plainMatch) return parseFloat(str);
    return NaN;
  }

  // ── Overlay UI ───────────────────────────────────────────────────

  function createOverlay(video) {
    removeOverlay();
    STATE.activeVideo = video;
    STATE.inPoint = 0;
    STATE.outPoint = video.duration || 0;

    const overlay = document.createElement('div');
    overlay.id = 'sh-overlay';
    overlay.innerHTML = buildOverlayHTML(video);
    document.body.appendChild(overlay);
    STATE.overlay = overlay;

    bindOverlayEvents(overlay, video);
    startTimelineSync(overlay, video);
  }

  function buildOverlayHTML(video) {
    const dur = video.duration || 0;
    return `
      <div class="sh-panel">
        <div class="sh-header">
          <div class="sh-logo">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M6 9l3-3 3 3"/>
              <path d="M18 9l-3-3-3 3"/>
              <path d="M9 6v8a3 3 0 0 0 6 0V6"/>
              <line x1="6" y1="21" x2="18" y2="21" stroke-dasharray="2 2"/>
            </svg>
            <span>SHEARS</span>
          </div>
          <button class="sh-close" id="sh-close">&times;</button>
        </div>

        <div class="sh-config">
          <label class="sh-label">Prefix</label>
          <input type="text" id="sh-prefix" class="sh-input" value="${STATE.prefix}" placeholder="clip prefix" />
          <label class="sh-label sh-label-gap">Res</label>
          <select id="sh-resolution" class="sh-input">
            <option value="source">Source (${video.videoWidth}&times;${video.videoHeight})</option>
            <option value="720">720p</option>
            <option value="480">480p</option>
            <option value="360">360p</option>
          </select>
        </div>

        <div class="sh-seek-row">
          <label class="sh-label">Seek</label>
          <input type="text" id="sh-seek-input" class="sh-input sh-time-input" value="${formatTime(0)}" title="Type a time and press Enter to seek" />
          <span class="sh-of">/ ${formatTime(dur)}</span>
        </div>

        <div class="sh-timeline-wrap">
          <div class="sh-timeline" id="sh-timeline">
            <div class="sh-timeline-bg"></div>
            <div class="sh-timeline-progress" id="sh-progress"></div>
            <div class="sh-timeline-selection" id="sh-selection"></div>
            <div class="sh-handle sh-handle-in" id="sh-handle-in" title="In Point"></div>
            <div class="sh-handle sh-handle-out" id="sh-handle-out" title="Out Point"></div>
            <div class="sh-playhead" id="sh-playhead"></div>
          </div>
          <div class="sh-points">
            <div class="sh-point">
              <span class="sh-point-label">IN</span>
              <input type="text" id="sh-in-input" class="sh-input sh-time-input" value="${formatTime(0)}" title="Type a time and press Enter" />
            </div>
            <div class="sh-point-duration">
              <span id="sh-clip-dur">${formatTime(dur)}</span>
            </div>
            <div class="sh-point">
              <span class="sh-point-label">OUT</span>
              <input type="text" id="sh-out-input" class="sh-input sh-time-input" value="${formatTime(dur)}" title="Type a time and press Enter" />
            </div>
          </div>
        </div>

        <div class="sh-transport">
          <button class="sh-btn sh-btn-sm" id="sh-back5" title="-5s">\u23EA 5s</button>
          <button class="sh-btn sh-btn-sm" id="sh-frame-back" title="Prev frame">\u25C2</button>
          <button class="sh-btn sh-btn-play" id="sh-play" title="Play/Pause">\u25B6</button>
          <button class="sh-btn sh-btn-sm" id="sh-frame-fwd" title="Next frame">\u25B8</button>
          <button class="sh-btn sh-btn-sm" id="sh-fwd5" title="+5s">5s \u23E9</button>
        </div>

        <div class="sh-actions">
          <button class="sh-btn sh-btn-mark" id="sh-set-in">Set IN [I]</button>
          <button class="sh-btn sh-btn-mark" id="sh-set-out">Set OUT [O]</button>
          <button class="sh-btn sh-btn-preview" id="sh-preview">Preview</button>
          <button class="sh-btn sh-btn-record" id="sh-record">
            <span class="sh-rec-dot"></span>
            Clip &amp; Save
          </button>
        </div>

        <div class="sh-batch">
          <div class="sh-batch-header">
            <label class="sh-label">Batch Queue</label>
            <span class="sh-badge" id="sh-batch-count">0</span>
          </div>
          <button class="sh-btn sh-btn-sm sh-btn-queue" id="sh-add-queue">+ Queue Clip</button>
          <button class="sh-btn sh-btn-sm sh-btn-batch-go" id="sh-batch-go">Record All</button>
          <div class="sh-queue-list" id="sh-queue-list"></div>
        </div>

        <div class="sh-status" id="sh-status"></div>
        <div class="sh-counter">Clips saved: <span id="sh-clip-count">${STATE.clipCount}</span></div>
      </div>
    `;
  }

  // ── Event Binding ────────────────────────────────────────────────

  function bindOverlayEvents(overlay, video) {
    const $ = (s) => overlay.querySelector(s);

    $('#sh-close').onclick = removeOverlay;
    $('#sh-prefix').oninput = (e) => { STATE.prefix = e.target.value || 'clip'; };

    // ── Editable seek input ──
    $('#sh-seek-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const t = parseTime(e.target.value);
        if (!isNaN(t) && t >= 0 && t <= video.duration) {
          video.currentTime = t;
          flashStatus('Seeked to ' + formatTime(t));
        } else {
          flashStatus('Invalid time');
        }
        e.target.blur();
      }
    });

    // ── Editable IN input ──
    $('#sh-in-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const t = parseTime(e.target.value);
        if (!isNaN(t) && t >= 0 && t < STATE.outPoint) {
          STATE.inPoint = t;
          updatePointsDisplay();
          flashStatus('IN set: ' + formatTime(t));
        } else {
          flashStatus('Invalid IN time');
          e.target.value = formatTime(STATE.inPoint);
        }
        e.target.blur();
      }
    });

    // ── Editable OUT input ──
    $('#sh-out-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const t = parseTime(e.target.value);
        if (!isNaN(t) && t > STATE.inPoint && t <= video.duration) {
          STATE.outPoint = t;
          updatePointsDisplay();
          flashStatus('OUT set: ' + formatTime(t));
        } else {
          flashStatus('Invalid OUT time');
          e.target.value = formatTime(STATE.outPoint);
        }
        e.target.blur();
      }
    });

    // Select-all on focus for time inputs
    ['#sh-seek-input', '#sh-in-input', '#sh-out-input'].forEach((sel) => {
      $(sel).addEventListener('focus', (e) => e.target.select());
    });

    // Transport
    $('#sh-play').onclick = () => {
      if (video.paused) { video.play(); $('#sh-play').textContent = '\u23F8'; }
      else { video.pause(); $('#sh-play').textContent = '\u25B6'; }
    };
    $('#sh-back5').onclick = () => { video.currentTime = Math.max(0, video.currentTime - 5); };
    $('#sh-fwd5').onclick = () => { video.currentTime = Math.min(video.duration, video.currentTime + 5); };
    $('#sh-frame-back').onclick = () => { video.pause(); video.currentTime = Math.max(0, video.currentTime - 1/30); };
    $('#sh-frame-fwd').onclick = () => { video.pause(); video.currentTime = Math.min(video.duration, video.currentTime + 1/30); };

    // IN/OUT buttons
    $('#sh-set-in').onclick = () => setInPoint(video);
    $('#sh-set-out').onclick = () => setOutPoint(video);

    // Preview
    $('#sh-preview').onclick = () => {
      video.currentTime = STATE.inPoint;
      video.play();
      const check = setInterval(() => {
        if (video.currentTime >= STATE.outPoint) { video.pause(); clearInterval(check); }
      }, 50);
    };

    // Record
    $('#sh-record').onclick = () => recordClip(video);

    // Batch
    $('#sh-add-queue').onclick = () => addToQueue(video);
    $('#sh-batch-go').onclick = () => processBatch(video);

    // Timeline scrubbing
    const timeline = $('#sh-timeline');
    let dragging = null;

    timeline.addEventListener('mousedown', (e) => {
      const rect = timeline.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const inPos = STATE.inPoint / video.duration;
      const outPos = STATE.outPoint / video.duration;
      if (Math.abs(x - inPos) < 0.02) dragging = 'in';
      else if (Math.abs(x - outPos) < 0.02) dragging = 'out';
      else { video.currentTime = x * video.duration; dragging = 'scrub'; }
    });

    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const rect = timeline.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = x * video.duration;
      if (dragging === 'in') { STATE.inPoint = Math.min(t, STATE.outPoint - 0.1); updatePointsDisplay(); }
      else if (dragging === 'out') { STATE.outPoint = Math.max(t, STATE.inPoint + 0.1); updatePointsDisplay(); }
      else { video.currentTime = t; }
    });

    document.addEventListener('mouseup', () => { dragging = null; });

    // Keyboard shortcuts
    const keyHandler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      switch (e.key.toLowerCase()) {
        case 'i': setInPoint(video); break;
        case 'o': setOutPoint(video); break;
        case ' ': e.preventDefault(); $('#sh-play').click(); break;
        case 'arrowleft': video.currentTime = Math.max(0, video.currentTime - (e.shiftKey ? 5 : 1/30)); break;
        case 'arrowright': video.currentTime = Math.min(video.duration, video.currentTime + (e.shiftKey ? 5 : 1/30)); break;
        case 'q': addToQueue(video); break;
        case 'r': if (!e.ctrlKey && !e.metaKey) recordClip(video); break;
      }
    };
    document.addEventListener('keydown', keyHandler);
    overlay._keyHandler = keyHandler;
  }

  // ── Point Management ─────────────────────────────────────────────

  function setInPoint(video) {
    STATE.inPoint = video.currentTime;
    if (STATE.inPoint >= STATE.outPoint) STATE.outPoint = video.duration;
    updatePointsDisplay();
    flashStatus('IN set: ' + formatTime(STATE.inPoint));
  }

  function setOutPoint(video) {
    STATE.outPoint = video.currentTime;
    if (STATE.outPoint <= STATE.inPoint) STATE.inPoint = 0;
    updatePointsDisplay();
    flashStatus('OUT set: ' + formatTime(STATE.outPoint));
  }

  function updatePointsDisplay() {
    const overlay = STATE.overlay;
    if (!overlay) return;
    const $ = (s) => overlay.querySelector(s);
    const inInput = $('#sh-in-input');
    const outInput = $('#sh-out-input');
    if (document.activeElement !== inInput) inInput.value = formatTime(STATE.inPoint);
    if (document.activeElement !== outInput) outInput.value = formatTime(STATE.outPoint);
    $('#sh-clip-dur').textContent = formatTime(STATE.outPoint - STATE.inPoint);
  }

  // ── Timeline Sync ────────────────────────────────────────────────

  function startTimelineSync(overlay, video) {
    const $ = (s) => overlay.querySelector(s);
    const update = () => {
      if (!STATE.overlay) return;
      const pct = (video.currentTime / video.duration) * 100;
      const inPct = (STATE.inPoint / video.duration) * 100;
      const outPct = (STATE.outPoint / video.duration) * 100;

      $('#sh-playhead').style.left = pct + '%';
      $('#sh-progress').style.width = pct + '%';
      $('#sh-selection').style.left = inPct + '%';
      $('#sh-selection').style.width = (outPct - inPct) + '%';
      $('#sh-handle-in').style.left = inPct + '%';
      $('#sh-handle-out').style.left = outPct + '%';

      const seekInput = $('#sh-seek-input');
      if (document.activeElement !== seekInput) seekInput.value = formatTime(video.currentTime);

      $('#sh-play').textContent = video.paused ? '\u25B6' : '\u23F8';
      requestAnimationFrame(update);
    };
    requestAnimationFrame(update);
  }

  // ── Recording ────────────────────────────────────────────────────

  async function recordClip(video) {
    if (STATE.isRecording) return;
    STATE.isRecording = true;
    const overlay = STATE.overlay;
    const $ = (s) => overlay.querySelector(s);
    const clipDuration = STATE.outPoint - STATE.inPoint;

    if (clipDuration <= 0) { flashStatus('Invalid clip range'); STATE.isRecording = false; return; }

    $('#sh-record').classList.add('sh-recording');
    flashStatus(`Recording ${formatTime(clipDuration)}...`);

    try {
      const resolution = $('#sh-resolution').value;
      let w = video.videoWidth, h = video.videoHeight;
      if (resolution !== 'source') {
        const targetH = parseInt(resolution);
        w = Math.round(targetH * (w / h));
        h = targetH;
      }

      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(30);

      try {
        if (video.captureStream) {
          const audioTracks = video.captureStream().getAudioTracks();
          audioTracks.forEach((t) => stream.addTrack(t));
        }
      } catch (e) { /* no audio */ }

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5000000 });

      STATE.chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) STATE.chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(STATE.chunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const filename = `${STATE.prefix}_${String(STATE.clipCount).padStart(4,'0')}_${Date.now()}.webm`;
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        STATE.clipCount++;
        $('#sh-clip-count').textContent = STATE.clipCount;
        $('#sh-record').classList.remove('sh-recording');
        STATE.isRecording = false;
        flashStatus(`Saved: ${filename}`);
      };

      video.currentTime = STATE.inPoint;
      await waitForSeek(video);
      video.play();
      recorder.start(100);

      const drawFrame = () => {
        if (video.currentTime >= STATE.outPoint || video.paused) { video.pause(); recorder.stop(); return; }
        ctx.drawImage(video, 0, 0, w, h);
        requestAnimationFrame(drawFrame);
      };
      requestAnimationFrame(drawFrame);

      setTimeout(() => { if (recorder.state === 'recording') { video.pause(); recorder.stop(); } }, (clipDuration + 2) * 1000);
    } catch (err) {
      console.error('Recording error:', err);
      flashStatus('Error: ' + err.message);
      $('#sh-record').classList.remove('sh-recording');
      STATE.isRecording = false;
    }
  }

  // ── Batch Queue ──────────────────────────────────────────────────

  function addToQueue(video) {
    const clip = { inPoint: STATE.inPoint, outPoint: STATE.outPoint, duration: STATE.outPoint - STATE.inPoint };
    STATE.batchClips.push(clip);
    updateQueueDisplay();
    flashStatus(`Queued clip ${STATE.batchClips.length}: ${formatTime(clip.inPoint)} \u2192 ${formatTime(clip.outPoint)}`);
  }

  function updateQueueDisplay() {
    const overlay = STATE.overlay;
    if (!overlay) return;
    const list = overlay.querySelector('#sh-queue-list');
    overlay.querySelector('#sh-batch-count').textContent = STATE.batchClips.length;

    list.innerHTML = STATE.batchClips.map((c, i) => `
      <div class="sh-queue-item">
        <span>#${i+1}</span>
        <span>${formatTime(c.inPoint)} \u2192 ${formatTime(c.outPoint)}</span>
        <span>(${formatTime(c.duration)})</span>
        <button class="sh-queue-remove" data-idx="${i}">&times;</button>
      </div>
    `).join('');

    list.querySelectorAll('.sh-queue-remove').forEach((btn) => {
      btn.onclick = () => { STATE.batchClips.splice(parseInt(btn.dataset.idx), 1); updateQueueDisplay(); };
    });
  }

  async function processBatch(video) {
    if (STATE.batchClips.length === 0) { flashStatus('Queue is empty'); return; }
    flashStatus(`Processing ${STATE.batchClips.length} clips...`);

    for (let i = 0; i < STATE.batchClips.length; i++) {
      const clip = STATE.batchClips[i];
      STATE.inPoint = clip.inPoint;
      STATE.outPoint = clip.outPoint;
      updatePointsDisplay();
      flashStatus(`Recording clip ${i+1}/${STATE.batchClips.length}...`);
      await new Promise((resolve) => recordClipWithCallback(video, resolve));
      await new Promise((r) => setTimeout(r, 500));
    }
    STATE.batchClips = [];
    updateQueueDisplay();
    flashStatus('Batch complete!');
  }

  async function recordClipWithCallback(video, onDone) {
    if (STATE.isRecording) { onDone(); return; }
    STATE.isRecording = true;
    const overlay = STATE.overlay;
    const $ = (s) => overlay.querySelector(s);
    const clipDuration = STATE.outPoint - STATE.inPoint;

    try {
      const resolution = $('#sh-resolution').value;
      let w = video.videoWidth, h = video.videoHeight;
      if (resolution !== 'source') { const tH = parseInt(resolution); w = Math.round(tH * (w/h)); h = tH; }

      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5000000 });
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const filename = `${STATE.prefix}_${String(STATE.clipCount).padStart(4,'0')}_${Date.now()}.webm`;
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        STATE.clipCount++;
        if ($('#sh-clip-count')) $('#sh-clip-count').textContent = STATE.clipCount;
        STATE.isRecording = false;
        onDone();
      };

      video.currentTime = STATE.inPoint;
      await waitForSeek(video);
      video.play();
      recorder.start(100);
      const drawFrame = () => {
        if (video.currentTime >= STATE.outPoint || video.paused) { video.pause(); recorder.stop(); return; }
        ctx.drawImage(video, 0, 0, w, h);
        requestAnimationFrame(drawFrame);
      };
      requestAnimationFrame(drawFrame);
      setTimeout(() => { if (recorder.state === 'recording') { video.pause(); recorder.stop(); } }, (clipDuration + 2) * 1000);
    } catch (err) { STATE.isRecording = false; onDone(); }
  }

  // ── Utilities ────────────────────────────────────────────────────

  function waitForSeek(video) {
    return new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
  }

  function flashStatus(msg) {
    const el = STATE.overlay?.querySelector('#sh-status');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('sh-status-flash');
    setTimeout(() => el.classList.remove('sh-status-flash'), 1500);
  }

  function removeOverlay() {
    if (STATE.overlay) {
      if (STATE.overlay._keyHandler) document.removeEventListener('keydown', STATE.overlay._keyHandler);
      STATE.overlay.remove();
      STATE.overlay = null;
    }
  }

  // ── Message Handler ──────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'scan') {
      const videos = discoverVideos();
      sendResponse({
        count: videos.length,
        videos: videos.map((v, i) => ({
          index: i,
          src: v.src || v.querySelector('source')?.src || '(blob)',
          duration: v.duration || 0,
          width: v.videoWidth,
          height: v.videoHeight,
          paused: v.paused,
        })),
      });
    } else if (msg.action === 'activate') {
      const videos = discoverVideos();
      if (videos[msg.index]) { createOverlay(videos[msg.index]); sendResponse({ ok: true }); }
      else { sendResponse({ ok: false, error: 'Video not found' }); }
    }
    return true;
  });
})();
