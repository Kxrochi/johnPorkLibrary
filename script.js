// State & Storage
const STORAGE_KEYS = {
    BORROWS: 'blueLibrary.borrows',
    AVAILABILITY: 'blueLibrary.availability',
    USERNAME: 'blueLibrary.username',
    MODE: 'blueLibrary.mode',
};

const state = {
    mode: 'user', // 'user' | 'admin'
    username: '',
    activeRoute: 'home',
    activeSearchTab: 'books',
};

function loadStorage() {
    const borrows = JSON.parse(localStorage.getItem(STORAGE_KEYS.BORROWS) || '[]');
    const availability = JSON.parse(localStorage.getItem(STORAGE_KEYS.AVAILABILITY) || '{}');
    state.username = localStorage.getItem(STORAGE_KEYS.USERNAME) || '';
    state.mode = localStorage.getItem(STORAGE_KEYS.MODE) || 'user';
    return { borrows, availability };
}

function saveStorage({ borrows, availability }) {
    if (borrows) localStorage.setItem(STORAGE_KEYS.BORROWS, JSON.stringify(borrows));
    if (availability) localStorage.setItem(STORAGE_KEYS.AVAILABILITY, JSON.stringify(availability));
    localStorage.setItem(STORAGE_KEYS.USERNAME, state.username);
    localStorage.setItem(STORAGE_KEYS.MODE, state.mode);
}

// Utilities
function qs(sel, root = document) { return root.querySelector(sel); }
function qsa(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

function formatDate(iso) {
    return new Date(iso).toLocaleString();
}

function timeLeftString(dueIso) {
    const ms = new Date(dueIso) - new Date();
    if (ms <= 0) return 'Overdue';
    const days = Math.floor(ms / (24*60*60*1000));
    const hours = Math.floor((ms % (24*60*60*1000)) / (60*60*1000));
    return `${days}d ${hours}h left`;
}

function coverUrl(coverId, size = 'M') {
    if (!coverId) return 'https://via.placeholder.com/256x384?text=No+Cover';
    return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;
}

function workKeyFromAnyKey(key) {
    // keys like "/works/OL12345W" or "/books/OL..."; prefer works
    if (!key) return null;
    if (key.startsWith('/works/')) return key;
    return key.replace('/books/', '/works/');
}

function computeDue(isoBorrowed) {
    const d = new Date(isoBorrowed);
    d.setDate(d.getDate() + 14);
    return d.toISOString();
}

// Author name resolution with simple cache
const authorNameCache = new Map();

async function fetchAuthorName(authorKey) {
    if (!authorKey) return '';
    if (authorNameCache.has(authorKey)) return authorNameCache.get(authorKey);
    try {
        const res = await fetch(`https://openlibrary.org${authorKey}.json`);
        if (!res.ok) throw new Error('author fetch failed');
        const data = await res.json();
        const name = data && data.name ? data.name : authorKey.split('/').pop();
        authorNameCache.set(authorKey, name);
        return name;
    } catch (_) {
        const fallback = authorKey.split('/').pop();
        authorNameCache.set(authorKey, fallback);
        return fallback;
    }
}

async function resolveAuthorNames(details) {
    const keys = (details.authors || [])
        .map(a => a && a.author && a.author.key)
        .filter(Boolean);
    if (!keys.length) return [];
    const names = await Promise.all(keys.map(k => fetchAuthorName(k)));
    return names.filter(Boolean);
}

// Routing
function showRoute(route) {
    state.activeRoute = route;
    qsa('.route').forEach(s => s.classList.add('hidden'));
    qs(`#route-${route}`).classList.remove('hidden');
    qsa('.nav-link').forEach(btn => {
        if (btn.dataset.route === route) btn.classList.add('bg-sky/60');
        else btn.classList.remove('bg-sky/60');
    });
    if (route === 'borrowed') renderBorrowed();
    if (route === 'admin') renderAdmin();
}

// Mode & username
function applyModeVisibility() {
    const isAdmin = state.mode === 'admin';
    qsa('.admin-only').forEach(el => el.classList.toggle('hidden', !isAdmin));
    qsa('.user-only').forEach(el => el.classList.toggle('hidden', isAdmin));
    qs('#modeLabel').textContent = `Mode: ${isAdmin ? 'Admin' : 'User'}`;
    const dot = qs('#modeSwitch').parentElement.querySelector('.dot');
    dot.style.left = isAdmin ? 'calc(100% - 1.25rem)' : '0.25rem';
}

// Home - Subject carousels
const SUBJECTS = [
    { key: 'science_fiction', label: 'Science Fiction' },
    { key: 'fantasy', label: 'Fantasy' },
    { key: 'mystery_and_detective_stories', label: 'Mystery' },
    { key: 'romance', label: 'Romance' },
    { key: 'young_adult_fiction', label: 'Young Adult' },
];

async function fetchSubject(subjectKey, limit = 18) {
    const url = `https://openlibrary.org/subjects/${encodeURIComponent(subjectKey)}.json?limit=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Subject fetch failed');
    return res.json();
}

function renderCarousel(subjectLabel, works) {
    const container = document.createElement('div');
    container.innerHTML = `
        <h3 class="text-xl font-semibold mb-2 text-white">${subjectLabel}</h3>
        <div class="relative">
            <div class="flex gap-3 overflow-x-auto pb-2 snap-x" style="scrollbar-width: thin;">
                ${works.map(w => `
                    <button class="min-w-[140px] snap-start group book-card" data-open-work='${JSON.stringify({
                        key: w.key,
                        cover_id: w.cover_id || (w.covers && w.covers[0]) || null,
                        title: w.title,
                    }).replace(/'/g, '&apos;')}'>
                        <div class="aspect-[2/3] rounded bg-sky/30 overflow-hidden border border-sky card-frame">
                            <img class="w-full h-full object-cover group-hover:opacity-90" src="${coverUrl(w.cover_id || (w.covers && w.covers[0]))}" alt="${w.title}" />
                        </div>
                        <div class="mt-1 text-xs text-mist line-clamp-2 text-left">${w.title}</div>
                    </button>
                `).join('')}
            </div>
        </div>
    `;
    qs('#homeCarousels').appendChild(container);
}

async function loadHome() {
    qs('#homeCarousels').innerHTML = '';
    await Promise.all(SUBJECTS.map(async s => {
        try {
            const data = await fetchSubject(s.key);
            renderCarousel(s.label, data.works || []);
        } catch (e) {
            console.error(e);
        }
    }));
}

// Search
async function searchBooks(query) {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=50`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Search failed');
    return res.json();
}

async function searchAuthors(query) {
    const url = `https://openlibrary.org/search/authors.json?q=${encodeURIComponent(query)}&limit=50`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Author search failed');
    return res.json();
}

async function searchInside(query) {
    const url = `https://openlibrary.org/search/inside.json?q=${encodeURIComponent(query)}&limit=50`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Inside search failed');
    return res.json();
}

function renderSearchResults(tab, data) {
    const grid = qs('#searchResults');
    grid.innerHTML = '';
    if (tab === 'books') {
        const docs = data.docs || [];
        docs.forEach(d => {
            const coverId = d.cover_i || (d.covers && d.covers[0]);
            const title = d.title || 'Untitled';
            const workKey = (d.key && d.key.startsWith('/works/')) ? d.key : (d.work_key && d.work_key[0] ? `/works/${d.work_key[0]}` : null);
            const btn = document.createElement('button');
            btn.className = 'group text-left book-card';
            btn.innerHTML = `
                <div class="aspect-[2/3] rounded bg-sky/30 overflow-hidden border border-sky card-frame">
                    <img class="w-full h-full object-cover group-hover:opacity-90" src="${coverUrl(coverId)}" alt="${title}" />
                </div>
                <div class="mt-2 text-sm text-mist line-clamp-2">${title}</div>
            `;
            btn.addEventListener('click', () => openBookModal({ key: workKey, cover_id: coverId, title }));
            grid.appendChild(btn);
        });
    } else if (tab === 'authors') {
        const docs = data.docs || [];
        docs.forEach(a => {
            const div = document.createElement('div');
            div.className = 'p-3 rounded bg-sky/20 border border-sky';
            div.innerHTML = `
                <div class="font-medium text-white">${a.name || 'Unknown'}</div>
                <div class="text-xs text-mist">Works: ${a.work_count || 0}</div>
            `;
            grid.appendChild(div);
        });
    } else if (tab === 'inside') {
        const hits = data.hits || [];
        hits.forEach(h => {
            const title = h.title || 'Untitled';
            const workKey = h.key && h.key.startsWith('/works/') ? h.key : null;
            const div = document.createElement('button');
            div.className = 'p-3 rounded bg-sky/20 border border-sky text-left hover:bg-sky/30';
            div.innerHTML = `
                <div class="font-medium text-white">${title}</div>
                <div class="text-xs text-mist line-clamp-2">${(h.snippet || '').replace(/<[^>]+>/g,'')}</div>
            `;
            if (workKey) div.addEventListener('click', () => openBookModal({ key: workKey, cover_id: null, title }));
            grid.appendChild(div);
        });
    }
}

async function performSearch() {
    const q = qs('#searchInput').value.trim();
    if (!q) return;
    const tab = state.activeSearchTab;
    qs('#searchResults').innerHTML = '<div class="col-span-full text-mist">Loading...</div>';
    try {
        if (tab === 'books') {
            const data = await searchBooks(q);
            renderSearchResults('books', data);
        } else if (tab === 'authors') {
            const data = await searchAuthors(q);
            renderSearchResults('authors', data);
        } else {
            const data = await searchInside(q);
            renderSearchResults('inside', data);
        }
    } catch (e) {
        console.error(e);
        qs('#searchResults').innerHTML = '<div class="col-span-full text-red-300">Search error. Try again.</div>';
    }
}

// Modal & book details
async function fetchWorkDetails(workKey) {
    const url = `https://openlibrary.org${workKey}.json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Work details failed');
    return res.json();
}

async function fetchWorkEditions(workKey, limit = 10) {
    const url = `https://openlibrary.org${workKey}/editions.json?limit=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Editions fetch failed');
    return res.json();
}

async function openBookModal({ key, cover_id, title }) {
    const workKey = workKeyFromAnyKey(key);
    if (!workKey) return;
    qs('#modalContent').innerHTML = `<div class="text-mist">Loading details...</div>`;
    qs('#bookModal').classList.remove('hidden');

    let details, editions;
    try {
        [details, editions] = await Promise.all([
            fetchWorkDetails(workKey),
            fetchWorkEditions(workKey)
        ]);
    } catch (e) {
        console.error(e);
        qs('#modalContent').innerHTML = `<div class="text-red-300">Failed to load book details.</div>`;
        return;
    }

    const desc = typeof details.description === 'string' ? details.description : (details.description && details.description.value) || 'No description available.';
    const edition = (editions && editions.entries && editions.entries[0]) || {};
    const isbn = (edition.isbn_13 && edition.isbn_13[0]) || (edition.isbn_10 && edition.isbn_10[0]) || '';
    const cover = cover_id || (details.covers && details.covers[0]) || (edition.covers && edition.covers[0]) || null;
    const authorNames = await resolveAuthorNames(details);

    const { availability, borrows } = loadStorage();
    const isAvailable = availability[workKey] !== false; // default true
    const borrowedBy = borrows.find(b => b.workKey === workKey && !b.returnedAt);

    const canBorrow = state.mode === 'user' && state.username && (isAvailable || (borrowedBy && borrowedBy.username === state.username));

    const html = `
        <div class="w-full md:w-1/3">
            <img class="w-full rounded border border-sky" src="${coverUrl(cover)}" alt="${details.title || title}" />
        </div>
        <div class="flex-1 space-y-3">
            <h3 class="text-xl font-semibold text-white">${details.title || title}</h3>
            <div class="text-sm text-mist">${authorNames.length ? authorNames.join(', ') : 'Unknown author'}</div>
            <div class="text-sm text-mist">ISBN: ${isbn || 'N/A'}</div>
            <p class="text-sm leading-relaxed text-gray-300 max-h-48 overflow-auto pr-2">${desc}</p>
            <div class="flex items-center gap-3">
                ${state.mode === 'user' ? `
                <button id="borrowBtn" class="px-4 py-2 rounded ${canBorrow ? 'bg-ice text-night hover:bg-mist hover:ring-2 ring-amber-300' : 'bg-sky/40 text-mist cursor-not-allowed'}">
                    ${borrowedBy && borrowedBy.username === state.username ? 'Borrowed' : (isAvailable ? 'Borrow' : 'Unavailable')}
                </button>` : ''}
                <div id="borrowStatus" class="text-sm text-mist"></div>
            </div>
        </div>
    `;
    qs('#modalContent').innerHTML = html;

    if (state.mode === 'user') {
        const btn = qs('#borrowBtn');
        if (btn && canBorrow && !(borrowedBy && borrowedBy.username === state.username)) {
            btn.addEventListener('click', () => handleBorrow({ workKey, title: details.title || title, isbn, coverId: cover }));
        }
        if (!state.username) {
            qs('#borrowStatus').textContent = 'Enter your name (top-right) to borrow.';
        } else if (!isAvailable && (!borrowedBy || borrowedBy.username !== state.username)) {
            qs('#borrowStatus').textContent = `Currently borrowed by ${borrowedBy ? borrowedBy.username : 'someone else'}.`;
        } else if (borrowedBy && borrowedBy.username === state.username) {
            qs('#borrowStatus').innerHTML = `You borrowed this on <span class="font-semibold text-amber-300">${formatDate(borrowedBy.borrowedAt)}</span>. Due <span class="font-semibold text-amber-300">${formatDate(borrowedBy.dueAt)}</span>.`;
        }
    }
}

function closeModal() {
    qs('#bookModal').classList.add('hidden');
}

// Borrowing logic
function handleBorrow({ workKey, title, isbn, coverId }) {
    if (!state.username) return;
    const { borrows, availability } = loadStorage();
    if (availability[workKey] === false) return;
    const borrowedAt = new Date().toISOString();
    const dueAt = computeDue(borrowedAt);
    borrows.push({
        id: `${workKey}:${Date.now()}`,
        workKey,
        title,
        isbn: isbn || '',
        coverId: coverId || null,
        username: state.username,
        borrowedAt,
        dueAt,
        returnedAt: null,
    });
    availability[workKey] = false; // single copy
    saveStorage({ borrows, availability });
    qs('#borrowStatus').innerHTML = `Borrowed! Due <span class="font-semibold text-amber-300">${formatDate(dueAt)}</span>.`;
    const btn = qs('#borrowBtn');
    if (btn) {
        btn.textContent = 'Borrowed';
        btn.classList.add('bg-sky/40','text-mist');
        btn.classList.remove('bg-ice','text-night','hover:bg-mist');
    }
}

// Render Borrowed (User)
function renderBorrowed() {
    const { borrows } = loadStorage();
    const mine = borrows.filter(b => b.username === state.username && !b.returnedAt);
    const container = qs('#borrowedList');
    container.innerHTML = '';
    if (!state.username) {
        container.innerHTML = '<div class="text-mist">Enter your name (top-right) to see borrowed books.</div>';
        return;
    }
    if (!mine.length) {
        container.innerHTML = '<div class="text-mist">No borrowed books yet.</div>';
        return;
    }
    mine.forEach(b => {
        const card = document.createElement('div');
        card.className = 'bg-ocean/60 border border-sky rounded p-3 flex gap-3';
        card.innerHTML = `
            <img class="w-20 h-28 object-cover rounded border border-sky" src="${coverUrl(b.coverId, 'M')}" alt="${b.title}">
            <div class="flex-1">
                <div class="font-medium text-white">${b.title}</div>
                <div class="text-xs text-mist">ISBN: ${b.isbn || 'N/A'}</div>
                <div class="text-xs text-mist">Borrowed: <span class="font-semibold text-amber-300">${formatDate(b.borrowedAt)}</span></div>
                <div class="text-xs ${new Date(b.dueAt) < new Date() ? 'text-red-300' : 'text-mist'}">Due: <span class="font-semibold ${new Date(b.dueAt) < new Date() ? 'text-red-300' : 'text-amber-300'}">${formatDate(b.dueAt)}</span> (${timeLeftString(b.dueAt)})</div>
            </div>
        `;
        container.appendChild(card);
    });
}

// Admin render
function renderAdmin() {
    const { borrows } = loadStorage();
    const tbody = qs('#adminTableBody');
    tbody.innerHTML = '';
    if (!borrows.length) {
        tbody.innerHTML = '<tr><td class="px-3 py-2 text-mist" colspan="7">No borrowed books.</td></tr>';
        return;
    }
    borrows.forEach(b => {
        if (b.returnedAt) return; // only active
        const tr = document.createElement('tr');
        const overdue = new Date(b.dueAt) < new Date();
        tr.innerHTML = `
            <td class="px-3 py-2">${b.username}</td>
            <td class="px-3 py-2">${b.title}</td>
            <td class="px-3 py-2">${b.isbn || 'N/A'}</td>
            <td class="px-3 py-2"><span class="font-semibold text-amber-300">${formatDate(b.borrowedAt)}</span></td>
            <td class="px-3 py-2"><span class="font-semibold ${new Date(b.dueAt) < new Date() ? 'text-red-300' : 'text-amber-300'}">${formatDate(b.dueAt)}</span></td>
            <td class="px-3 py-2 ${overdue ? 'text-red-300' : 'text-mist'}">${overdue ? 'Overdue' : timeLeftString(b.dueAt)}</td>
            <td class="px-3 py-2">
                <button class="text-xs bg-ice text-night px-2 py-1 rounded hover:bg-mist hover:ring-2 ring-cyan-300" data-return-id="${b.id}">Mark Returned</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function adminMarkReturned(id) {
    const store = loadStorage();
    const b = store.borrows.find(x => x.id === id);
    if (!b) return;
    b.returnedAt = new Date().toISOString();
    store.availability[b.workKey] = true;
    saveStorage(store);
    renderAdmin();
}

function adminCheckAvailability(query) {
    const { borrows, availability } = loadStorage();
    const q = query.trim().toLowerCase();
    if (!q) return { text: '', available: null };
    const active = borrows.find(b => !b.returnedAt && (b.title.toLowerCase().includes(q) || (b.isbn && b.isbn.toLowerCase() === q)));
    if (active) return { text: `Not available - borrowed by ${active.username}`, available: false };
    // If we had a matched workKey we could read availability map; with query, we default to available when not found
    return { text: 'Likely available (no active borrow found)', available: true };
}

// Events
function wireEvents() {
    // Nav
    qsa('.nav-link').forEach(btn => btn.addEventListener('click', () => {
        const route = btn.dataset.route;
        showRoute(route);
    }));

    // Mode switch
    const modeSwitch = qs('#modeSwitch');
    modeSwitch.checked = state.mode === 'admin';
    modeSwitch.addEventListener('change', () => {
        state.mode = modeSwitch.checked ? 'admin' : 'user';
        saveStorage({});
        applyModeVisibility();
        showRoute(state.mode === 'admin' ? 'admin' : 'home');
    });

    // Username input
    const usernameInput = qs('#usernameInput');
    usernameInput.value = state.username;
    usernameInput.addEventListener('change', () => {
        state.username = usernameInput.value.trim();
        saveStorage({});
        if (state.activeRoute === 'borrowed') renderBorrowed();
    });

    // Search tabs
    qsa('.search-tab').forEach(tabBtn => tabBtn.addEventListener('click', () => {
        qsa('.search-tab').forEach(b => b.classList.remove('bg-sky/50'));
        tabBtn.classList.add('bg-sky/50');
        state.activeSearchTab = tabBtn.dataset.tab;
        performSearch();
    }));

    // Search actions
    qs('#searchBtn').addEventListener('click', performSearch);
    qs('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') performSearch(); });

    // Modal close
    qsa('[data-modal-close]').forEach(el => el.addEventListener('click', closeModal));
    qs('#bookModal').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

    // Delegate open work from carousels
    document.body.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-open-work]');
        if (btn) {
            const payload = JSON.parse(btn.getAttribute('data-open-work').replaceAll('&apos;', "'"));
            openBookModal(payload);
        }
        const retBtn = e.target.closest('[data-return-id]');
        if (retBtn) adminMarkReturned(retBtn.getAttribute('data-return-id'));
    });

    // Admin availability
    const aInput = qs('#adminAvailabilityInput');
    qs('#adminAvailabilityBtn').addEventListener('click', () => {
        const { text, available } = adminCheckAvailability(aInput.value);
        const el = qs('#adminAvailabilityResult');
        el.textContent = text;
        el.className = `text-sm ${available === null ? 'text-mist' : available ? 'text-green-300' : 'text-red-300'}`;
    });
}

// Init
async function init() {
    const { } = loadStorage();
    applyModeVisibility();
    wireEvents();
    showRoute('home');
    await loadHome();
    setupJellyCursor();
    setupCardHoverHighlight();
}

window.addEventListener('DOMContentLoaded', init);


// Jelly cursor setup using GSAP
function setupJellyCursor() {
    if (!window.gsap) return;
    const elasticCursor = document.getElementById('jelly-cursor');
    if (!elasticCursor) return;
    const isTouchDevice = 'ontouchstart' in window;
    const pos = { x: 0, y: 0 };
    const vel = { x: 0, y: 0 };
    let targetPos = { x: 0, y: 0 };
    let isHoveringClickable = false;

    function getScale(diffX, diffY) {
        const distance = Math.sqrt(Math.pow(diffX, 2) + Math.pow(diffY, 2));
        return Math.min(distance / 100, 0.25);
    }
    function getAngle(diffX, diffY) {
        return (Math.atan2(diffY, diffX) * 180) / Math.PI;
    }

    const setX = gsap.quickSetter(elasticCursor, 'x', 'px');
    const setY = gsap.quickSetter(elasticCursor, 'y', 'px');
    const setRotation = gsap.quickSetter(elasticCursor, 'rotate', 'deg');
    const setScaleX = gsap.quickSetter(elasticCursor, 'scaleX');
    const setScaleY = gsap.quickSetter(elasticCursor, 'scaleY');
    const setOpacity = gsap.quickSetter(elasticCursor, 'opacity');

    function update() {
        const rotation = getAngle(vel.x, vel.y);
        const scale = getScale(vel.x, vel.y);
        setX(pos.x);
        setY(pos.y);
        setRotation(rotation);
        if (!isHoveringClickable) {
            setScaleX(1 + scale);
            setScaleY(1 - scale);
        }
    }
    function animate() {
        const speed = 0.35;
        pos.x += (targetPos.x - pos.x) * speed;
        pos.y += (targetPos.y - pos.y) * speed;
        vel.x = targetPos.x - pos.x;
        vel.y = targetPos.y - pos.y;
        update();
        requestAnimationFrame(animate);
    }

    window.addEventListener('mousemove', (e) => {
        const { clientX, clientY } = e;
        targetPos.x = clientX;
        targetPos.y = clientY;
        update();
    });

    function handleCursorHover(isHovering) {
        isHoveringClickable = isHovering;
        gsap.to(elasticCursor, { scale: isHovering ? 0.5 : 1, duration: 0.3, ease: 'power2.out' });
    }
    document.querySelectorAll('a, button').forEach((element) => {
        element.addEventListener('mouseenter', () => handleCursorHover(true));
        element.addEventListener('mouseleave', () => handleCursorHover(false));
    });
    function hideCursor() { gsap.to(elasticCursor, { opacity: 0, duration: 0.7, ease: 'power2.out' }); }
    function showCursor() { gsap.to(elasticCursor, { opacity: 1, duration: 0.7, ease: 'power2.out' }); }
    document.addEventListener('mouseleave', hideCursor);
    document.addEventListener('mouseenter', showCursor);
    const iframes = document.querySelectorAll('iframe');
    iframes.forEach((iframe) => {
        iframe.addEventListener('mouseenter', hideCursor);
        iframe.addEventListener('mouseleave', showCursor);
    });
    if (!isTouchDevice) animate();
    setOpacity(1);
}

// Highlight effect on book cards using GSAP
function setupCardHoverHighlight() {
    if (!window.gsap) return;
    document.addEventListener('mouseenter', (e) => {
        const frame = e.target.closest('.card-frame');
        if (!frame) return;
        gsap.to(frame, {
            boxShadow: '0 0 0 1px rgba(65,90,119,0.9), 0 10px 24px rgba(17, 24, 39, 0.6), 0 0 32px rgba(65,90,119,0.45)',
            borderColor: 'rgb(119, 141, 169)',
            scale: 1.03,
            duration: 0.2,
            ease: 'power2.out'
        });
    }, true);
    document.addEventListener('mouseleave', (e) => {
        const frame = e.target.closest('.card-frame');
        if (!frame) return;
        gsap.to(frame, {
            boxShadow: 'none',
            borderColor: 'rgb(27, 38, 59)',
            scale: 1,
            duration: 0.25,
            ease: 'power2.out'
        });
    }, true);
}

