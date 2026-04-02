document.getElementById('scan').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['content.css'] });
  } catch (e) { /* already injected */ }

  chrome.tabs.sendMessage(tab.id, { action: 'scan' }, (response) => {
    const results = document.getElementById('results');
    const empty = document.getElementById('empty');

    if (!response || response.count === 0) {
      empty.textContent = 'No videos found on this page';
      empty.style.display = 'block';
      return;
    }

    empty.style.display = 'none';
    results.innerHTML = '';

    response.videos.forEach((v, i) => {
      const card = document.createElement('div');
      card.className = 'video-card';
      card.innerHTML = `
        <div class="video-card-top">
          <span class="video-index">VIDEO #${i + 1}</span>
          <span class="video-status ${v.paused ? 'paused' : 'playing'}">
            ${v.paused ? 'PAUSED' : 'PLAYING'}
          </span>
        </div>
        <div class="video-meta">
          <span>${v.width}\u00D7${v.height}</span>
          <span>${formatDur(v.duration)}</span>
        </div>
        <div class="video-src" title="${v.src}">${v.src}</div>
      `;
      card.addEventListener('click', () => {
        chrome.tabs.sendMessage(tab.id, { action: 'activate', index: i });
        window.close();
      });
      results.appendChild(card);
    });
  });
});

function formatDur(s) {
  if (!s || isNaN(s)) return '--:--';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}
