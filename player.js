/**
 * VF3 YouTube Hub - Modular Player & Channel Logic
 * Connects #searchInput, #playBtn, #ytPlayer, #channelList and channels.json
 */

const STORAGE_KEY = 'vf3_hub_last_playback';
const CHANNELS_URL = './channels.json';

const playerState = {
  channels: [],
  activeChannelId: null
};

/**
 * Lấy tham chiếu tới các phần tử DOM chính trong index.html.
 * @returns {Object} Đối tượng chứa các DOM element.
 */
function getElements() {
  return {
    searchForm: document.getElementById('searchForm'),
    searchInput: document.getElementById('searchInput'),
    playBtn: document.getElementById('playBtn'),
    ytPlayer: document.getElementById('ytPlayer'),
    channelList: document.getElementById('channelList'),
    btnVietmap: document.getElementById('btnVietmap'),
    btnGmaps: document.getElementById('btnGmaps'),
    btnFullscreen: document.getElementById('btnFullscreen')
  };
}

/**
 * Tạo URL nhúng YouTube chuẩn với tham số tối ưu cho màn hình xe VF3.
 * @param {string} embedPath - Đường dẫn sau /embed/ (videoId, "videoseries", "live_stream", hoặc "").
 * @param {Object} extraParams - Tham số query bổ sung.
 * @returns {string} URL nhúng hoàn chỉnh.
 */
function buildEmbedUrl(embedPath, extraParams = {}) {
  const pathSegment = embedPath ? `/${embedPath}` : '';
  const url = new URL(`https://www.youtube-nocookie.com/embed${pathSegment}`);
  const origin = window.location.origin && window.location.origin !== 'null'
    ? window.location.origin
    : '';

  const params = {
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    playsinline: '1',
    enablejsapi: '1',
    ...(origin ? { origin } : {}),
    ...extraParams
  };

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });

  return url.toString();
}

/**
 * Phân tích đầu vào từ #searchInput:
 * - Nếu là link YouTube (chuẩn, youtu.be, playlist, shorts, live): trả về { type: 'embed', url }.
 * - Nếu là từ khóa tìm kiếm: trả về { type: 'keyword', query } để xử lý qua công cụ hỗ trợ.
 * @param {string} rawInput - Chuỗi người dùng nhập.
 * @returns {{ type: 'embed', url: string } | { type: 'keyword', query: string } | null}
 */
function parseSearchInput(rawInput) {
  const input = rawInput.trim();
  if (!input) return null;

  const isYouTubeUrl = /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(input);
  if (isYouTubeUrl) {
    try {
      const normalized = /^https?:\/\//i.test(input) ? input : `https://${input}`;
      const parsed = new URL(normalized);
      const host = parsed.hostname.replace(/^www\.|^m\./i, '').toLowerCase();

      // Link rút gọn youtu.be/<videoId>
      if (host === 'youtu.be') {
        const videoId = parsed.pathname.split('/').filter(Boolean)[0];
        const listId = parsed.searchParams.get('list');
        if (videoId) {
          return { type: 'embed', url: buildEmbedUrl(videoId, listId ? { list: listId } : {}) };
        }
      }

      // Link youtube.com (watch?v=, playlist?list=, shorts/, live/, embed/)
      if (host.includes('youtube.com')) {
        const videoId = parsed.searchParams.get('v');
        const listId = parsed.searchParams.get('list');
        const parts = parsed.pathname.split('/').filter(Boolean);

        if (videoId) {
          return { type: 'embed', url: buildEmbedUrl(videoId, listId ? { list: listId } : {}) };
        }
        if (listId) {
          return { type: 'embed', url: buildEmbedUrl('videoseries', { list: listId }) };
        }
        if (['shorts', 'live', 'embed'].includes(parts[0]) && parts[1]) {
          return { type: 'embed', url: buildEmbedUrl(parts[1]) };
        }
      }
    } catch (error) {
      console.warn('Không thể phân tích URL YouTube, chuyển sang tìm theo từ khóa:', error);
    }
  }

  return { type: 'keyword', query: input };
}

/**
 * Chuyển đổi đối tượng kênh trong channels.json thành URL nhúng YouTube (hoặc null nếu là loại search).
 * @param {Object} channel - Kênh ({ id, title, icon, type, value }).
 * @returns {string|null} URL nhúng hoặc null nếu cần mở tìm kiếm ngoài.
 */
function getChannelEmbedUrl(channel) {
  switch (channel.type) {
    case 'video':
      return buildEmbedUrl(channel.value);
    case 'playlist':
      return buildEmbedUrl('videoseries', { list: channel.value });
    case 'live':
      return buildEmbedUrl('live_stream', { channel: channel.value });
    case 'search':
    default:
      return null;
  }
}

/**
 * Tải danh sách kênh từ channels.json.
 * @returns {Promise<Array>} Danh sách kênh.
 */
async function loadChannelsData() {
  const response = await fetch(CHANNELS_URL, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Lỗi tải ${CHANNELS_URL}: HTTP ${response.status}`);
  }
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

/**
 * Render các nút bấm chọn kênh nhanh vào #channelList.
 * @param {Array} channels - Danh sách kênh.
 * @param {Object} dom - Các phần tử DOM.
 */
function renderChannelButtons(channels, dom) {
  if (!dom.channelList) return;
  dom.channelList.innerHTML = '';

  channels.forEach((channel) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'channel-btn';
    btn.dataset.channelId = channel.id;

    const iconSpan = document.createElement('span');
    iconSpan.className = 'channel-icon';
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = channel.icon || '▶';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'channel-title';
    titleSpan.textContent = channel.title;

    btn.append(iconSpan, titleSpan);
    btn.addEventListener('click', () => playChannel(channel, dom));
    dom.channelList.appendChild(btn);
  });
}

/**
 * Cập nhật trạng thái nút kênh đang được chọn trong #channelList.
 * @param {string|null} activeId - ID kênh đang phát hoặc null.
 * @param {Object} dom - Các phần tử DOM.
 */
function setActiveChannelButton(activeId, dom) {
  if (!dom.channelList) return;
  dom.channelList.querySelectorAll('.channel-btn').forEach((btn) => {
    const isSelected = Boolean(activeId && btn.dataset.channelId === activeId);
    btn.classList.toggle('active', isSelected);
    btn.classList.toggle('is-active', isSelected);
  });
}

/**
 * Ẩn thông báo hướng dẫn tìm kiếm (nếu đang hiển thị).
 */
function hideSearchNotice() {
  const existing = document.getElementById('vf3SearchNotice');
  if (existing) {
    existing.remove();
  }
}

/**
 * Hiển thị thông báo hướng dẫn dán link/chọn kênh và mở trang tìm kiếm YouTube hỗ trợ.
 * @param {string} query - Từ khóa người dùng cần tìm.
 */
function handleKeywordSearch(query) {
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  window.open(searchUrl, '_blank', 'noopener,noreferrer');
  showDockNotice(
    `YouTube đã ngừng hỗ trợ tìm từ khóa trực tiếp trong khung nhúng. Hãy dán link YouTube (youtube.com / youtu.be) vào ô tìm kiếm, chọn kênh có sẵn bên dưới, hoặc mở kết quả cho "${query}":`,
    searchUrl,
    'Mở tìm kiếm YouTube'
  );
}

/**
 * Phát URL nhúng trên iframe #ytPlayer và lưu vào localStorage.
 * @param {Object} payload - { embedUrl, channelId, searchQuery }.
 * @param {Object} dom - Các phần tử DOM.
 */
function playEmbed({ embedUrl, channelId = null, searchQuery = '' }, dom) {
  if (!dom.ytPlayer || !embedUrl) return;
  hideSearchNotice();
  dom.ytPlayer.src = embedUrl;
  playerState.activeChannelId = channelId;
  setActiveChannelButton(channelId, dom);
  saveLastPlayback({ embedUrl, channelId, searchQuery });
}

/**
 * Phát một kênh từ danh sách kênh nhanh.
 * @param {Object} channel - Đối tượng kênh.
 * @param {Object} dom - Các phần tử DOM.
 */
function playChannel(channel, dom) {
  const embedUrl = getChannelEmbedUrl(channel);
  if (embedUrl) {
    playEmbed({ embedUrl, channelId: channel.id }, dom);
    return;
  }

  playerState.activeChannelId = channel.id;
  setActiveChannelButton(channel.id, dom);
  handleKeywordSearch(channel.value || channel.title);
}

/**
 * Lưu kênh hoặc video cuối cùng vào localStorage.
 * @param {Object} data - Dữ liệu phiên phát.
 */
function saveLastPlayback(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) {
    console.warn('Không thể lưu localStorage:', error);
  }
}

/**
 * Đọc lại kênh hoặc video cuối cùng từ localStorage và tự động phát lại.
 * @param {Object} dom - Các phần tử DOM.
 */
function restoreLastPlayback(dom) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);

    if (saved.channelId) {
      const channel = playerState.channels.find((item) => item.id === saved.channelId);
      if (channel) {
        playChannel(channel, dom);
        return;
      }
    }

    if (saved.embedUrl) {
      if (dom.searchInput && saved.searchQuery) {
        dom.searchInput.value = saved.searchQuery;
      }
      playEmbed({ embedUrl: saved.embedUrl, channelId: null, searchQuery: saved.searchQuery || '' }, dom);
    }
  } catch (error) {
    console.warn('Không thể khôi phục localStorage:', error);
  }
}

/**
 * Xử lý tìm kiếm / phát link khi người dùng bấm #playBtn hoặc nhấn Enter.
 * @param {Event} event - Sự kiện submit.
 * @param {Object} dom - Các phần tử DOM.
 */
function handleSearch(event, dom) {
  event.preventDefault();
  if (!dom.searchInput) return;

  const rawValue = dom.searchInput.value;
  const parsed = parseSearchInput(rawValue);
  if (!parsed) return;

  if (parsed.type === 'embed') {
    playEmbed({ embedUrl: parsed.url, channelId: null, searchQuery: rawValue.trim() }, dom);
  } else {
    handleKeywordSearch(parsed.query);
  }

  dom.searchInput.blur();
}

/**
 * Bật/tắt chế độ toàn màn hình trình duyệt trên màn hình xe.
 */
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

/**
 * Hiển thị thông báo ngắn gọn khi không thể mở ứng dụng Android hoặc cần hướng dẫn.
 * @param {string} message - Nội dung thông báo.
 * @param {string} [actionUrl] - Link dự phòng (tùy chọn).
 * @param {string} [actionLabel] - Nhãn nút dự phòng (tùy chọn).
 */
function showDockNotice(message, actionUrl = '', actionLabel = '') {
  hideSearchNotice();

  const notice = document.createElement('div');
  notice.id = 'vf3SearchNotice';
  notice.setAttribute('role', 'status');
  Object.assign(notice.style, {
    position: 'fixed',
    top: '76px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '999',
    width: 'min(520px, calc(100vw - 24px))',
    padding: '14px 16px',
    borderRadius: '14px',
    backgroundColor: '#181d26',
    border: '1.5px solid #00d2ff',
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.7)',
    color: '#f4f7fb',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px'
  });

  const text = document.createElement('p');
  Object.assign(text.style, { margin: '0', fontSize: '0.92rem', lineHeight: '1.45' });
  text.textContent = message;

  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', gap: '8px', flexWrap: 'wrap' });

  if (actionUrl && actionLabel) {
    const linkBtn = document.createElement('a');
    linkBtn.href = actionUrl;
    linkBtn.target = '_blank';
    linkBtn.rel = 'noopener noreferrer';
    linkBtn.textContent = actionLabel;
    Object.assign(linkBtn.style, {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '48px',
      padding: '0 16px',
      borderRadius: '12px',
      backgroundColor: '#00d2ff',
      color: '#051017',
      fontWeight: '700',
      textDecoration: 'none'
    });
    actions.appendChild(linkBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Đóng';
  Object.assign(closeBtn.style, {
    minHeight: '48px',
    padding: '0 16px',
    borderRadius: '12px',
    backgroundColor: '#222938',
    color: '#f4f7fb',
    border: '1px solid rgba(255,255,255,0.12)',
    fontWeight: '600',
    cursor: 'pointer'
  });
  closeBtn.addEventListener('click', hideSearchNotice);

  actions.appendChild(closeBtn);
  notice.append(text, actions);
  document.body.appendChild(notice);
}

/**
 * Gọi Android Intent để mở ứng dụng bản đồ trên màn hình xe và báo lỗi nếu chưa cài đặt.
 * @param {Object} options - { intentUrl, notInstalledMessage, fallbackUrl, fallbackLabel }.
 */
function launchAndroidIntent({ intentUrl, notInstalledMessage, fallbackUrl = '', fallbackLabel = '' }) {
  let appOpened = false;

  const onVisibilityChange = () => {
    if (document.hidden) {
      appOpened = true;
      cleanup();
    }
  };

  const cleanup = () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  try {
    window.location.href = intentUrl;
  } catch (error) {
    cleanup();
    showDockNotice(notInstalledMessage, fallbackUrl, fallbackLabel);
    return;
  }

  setTimeout(() => {
    cleanup();
    if (!appOpened && document.visibilityState === 'visible') {
      showDockNotice(notInstalledMessage, fallbackUrl, fallbackLabel);
    }
  }, 1500);
}

/**
 * Đăng ký Service Worker (sw.js) để hỗ trợ PWA mở tức thì.
 */
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Đăng ký Service Worker thất bại:', error);
    });
  }
}

/**
 * Khởi tạo toàn bộ ứng dụng VF3 YouTube Hub.
 */
async function initApp() {
  const dom = getElements();

  dom.searchForm?.addEventListener('submit', (event) => handleSearch(event, dom));
  dom.btnFullscreen?.addEventListener('click', toggleFullscreen);

  dom.btnVietmap?.addEventListener('click', () => {
    launchAndroidIntent({
      intentUrl: 'intent://#Intent;package=vn.vietmap.live;scheme=vietmaplive;end',
      notInstalledMessage: 'Chưa phát hiện ứng dụng Vietmap Live. Vui lòng cài đặt file APK Vietmap Live trên màn hình xe VF3.'
    });
  });

  dom.btnGmaps?.addEventListener('click', () => {
    launchAndroidIntent({
      intentUrl: 'intent://maps.google.com/#Intent;scheme=https;package=com.google.android.apps.maps;end',
      notInstalledMessage: 'Không thể mở ứng dụng Google Maps trực tiếp. Bạn có thể mở Google Maps bản web bên dưới.',
      fallbackUrl: 'https://maps.google.com',
      fallbackLabel: 'Mở Google Maps Web'
    });
  });

  registerServiceWorker();

  try {
    playerState.channels = await loadChannelsData();
    renderChannelButtons(playerState.channels, dom);
    restoreLastPlayback(dom);
  } catch (error) {
    console.error('Lỗi khởi tạo VF3 YouTube Hub:', error);
  }
}

document.addEventListener('DOMContentLoaded', initApp);
