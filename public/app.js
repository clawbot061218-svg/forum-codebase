document.addEventListener('DOMContentLoaded', async () => {
    const DEFAULT_CATEGORIES = ['All', 'General', 'Product', 'Events', 'Support', 'Off-topic'];
    const page = document.body.dataset.page;
    const HEART_OUTLINE = '/forum/assets/heart-outline.svg';
    const HEART_FILLED = '/forum/assets/heart-filled.svg';
    const BOOKMARK_OUTLINE = '/forum/assets/bookmark-outline.svg';
    const BOOKMARK_FILLED = '/forum/assets/bookmark-filled.svg';
    const PROTECTED_PAGES = new Set(['new', 'me-posts', 'me-comments', 'me-favorites', 'post']);

    const auth = await getAuthState();
    decorateTopbar(auth);

    if (!auth.authenticated && PROTECTED_PAGES.has(page)) {
        renderAuthGate();
        return;
    }

    if (page === 'home') initHome(auth);
    if (page === 'hot') initHot(auth);
    if (page === 'new') initNewPost();
    if (page === 'me-posts') initMePosts();
    if (page === 'me-comments') initMeComments();
    if (page === 'me-favorites') initMeFavorites();
    if (page === 'post') initPostDetail();
    if (page === 'login') initLogin();
    if (page === 'register') initRegister();

    async function getAuthState() {
        try {
            const response = await fetch('/forum/api/auth/me');
            return await response.json();
        } catch {
            return { authenticated: false, user: null, inviteOnly: true };
        }
    }

    function getHeartIcon(liked) {
        return liked ? HEART_FILLED : HEART_OUTLINE;
    }

    function getBookmarkIcon(favorited) {
        return favorited ? BOOKMARK_FILLED : BOOKMARK_OUTLINE;
    }

    function escapeHtml(value) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(message, type = 'default') {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.textContent = message;
        toast.dataset.type = type;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2200);
    }

    function formatDate(value) {
        return new Date(value).toLocaleString();
    }

    async function api(url, options = {}) {
        const response = await fetch(url, {
            headers: {
                'Content-Type': 'application/json',
                ...(options.headers || {})
            },
            ...options
        });
        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }
        return { response, data };
    }

    function decorateTopbar(currentAuth) {
        const topbarActions = document.querySelector('.topbar-actions');
        if (!topbarActions) return;

        if (!currentAuth.authenticated) {
            topbarActions.innerHTML = '';
            topbarActions.insertAdjacentHTML(
                'beforeend',
                '<a class="topbar-link topbar-primary auth-link" href="/forum/register">注册</a><a class="topbar-link topbar-secondary auth-link" href="/forum/login">登录</a>'
            );
            return;
        }

        topbarActions.innerHTML = '';

        const userBadge = document.createElement('span');
        userBadge.className = 'user-badge';
        userBadge.textContent = currentAuth.user?.username ? `你好，${currentAuth.user.username}` : '已登录';

        const logoutButton = document.createElement('button');
        logoutButton.className = 'topbar-link topbar-secondary';
        logoutButton.type = 'button';
        logoutButton.textContent = '退出';
        logoutButton.addEventListener('click', async () => {
            await fetch('/forum/api/auth/logout', { method: 'POST' });
            location.href = '/forum/';
        });

        topbarActions.append(userBadge, logoutButton);
    }

    function renderAuthGate() {
        const main = document.querySelector('main.main') || document.querySelector('.main');
        if (!main) return;
        main.innerHTML = `
            <section class="card auth-gate">
                <h2>邀请制社区（Invite only）</h2>
                <p>未登录用户可以浏览帖子摘要，但无法进入详情页、发帖或评论。</p>
                <p>请先登录，或使用邀请码注册后继续。</p>
                <div class="auth-gate-actions">
                    <a class="ghost-button" href="/forum/register">注册</a>
                    <a class="topbar-link" href="/forum/login">登录</a>
                </div>
            </section>
        `;
    }

    function renderEmptyState(container, message) {
        container.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
    }

    function renderCategoryFilters(container, currentCategory) {
        container.innerHTML = '';
        DEFAULT_CATEGORIES.forEach((category) => {
            const button = document.createElement('button');
            button.className = `filter-button ${category === currentCategory ? 'active' : ''}`;
            button.dataset.category = category;
            button.textContent = category;
            container.appendChild(button);
        });
    }

    function renderCategoryOptions(select) {
        select.innerHTML = '';
        DEFAULT_CATEGORIES.filter((name) => name !== 'All').forEach((category) => {
            const option = document.createElement('option');
            option.value = category;
            option.textContent = category;
            select.appendChild(option);
        });
    }

    function renderPostCard(post, { showRank = false, rank = 0 } = {}) {
        const canViewDetail = post.can_view_detail !== false;
        const title = escapeHtml(post.title);
        const category = escapeHtml(post.category || 'General');
        const content = escapeHtml(post.content || '');
        const commentsCount = Number(post.comments_count || 0);
        const likes = Number(post.likes || 0);
        const favorites = Number(post.favorites || 0);
        const views = Number(post.views || 0);

        const titleNode = canViewDetail
            ? `<a class="post-title" href="/forum/post/${post.id}">${title}</a>`
            : `<span class="post-title locked" title="登录后可查看详情">${title}</span>`;

        const liked = Boolean(post.liked);
        const likeNode = canViewDetail
            ? `<button class="like-button ${liked ? 'liked' : ''}" data-id="${post.id}" aria-pressed="${liked}">
                    <img src="${getHeartIcon(liked)}" alt="Like">
                    <span>${likes}</span>
               </button>`
            : `<button class="like-button" data-locked="1">
                    <img src="${HEART_OUTLINE}" alt="Like">
                    <span>${likes}</span>
               </button>`;

        const favorited = Boolean(post.favorited);
        const favoriteNode = canViewDetail
            ? `<button class="favorite-button ${favorited ? 'favorited' : ''}" data-id="${post.id}" aria-pressed="${favorited}">
                    <img src="${getBookmarkIcon(favorited)}" alt="Favorite">
                    <span>${favorites}</span>
               </button>`
            : `<button class="favorite-button" data-locked="1">
                    <img src="${BOOKMARK_OUTLINE}" alt="Favorite">
                    <span>${favorites}</span>
               </button>`;

        const card = document.createElement('article');
        card.className = `post-card ${showRank ? 'ranked' : ''} ${canViewDetail ? 'clickable' : 'locked'}`;
        card.dataset.postId = String(post.id);
        card.dataset.canViewDetail = canViewDetail ? '1' : '0';
        card.innerHTML = `
            ${showRank ? `<div class="rank-badge">${rank}</div>` : ''}
            <div class="post-header">
                <div>
                    ${titleNode}
                    <div class="post-meta">${formatDate(post.created_at)} · ${category}</div>
                </div>
                <span class="post-category">${category}</span>
            </div>
            <div class="post-content clamp">${content}</div>
            <div class="post-actions">
                ${likeNode}
                ${favoriteNode}
                <div class="meta-chip">${commentsCount} 评论</div>
                <div class="meta-chip">${views} 浏览</div>
            </div>
        `;

        return card;
    }

    function bindLockedActions(container) {
        container.addEventListener('click', (event) => {
            const locked = event.target.closest('[data-locked="1"]');
            if (!locked) return;
            event.preventDefault();
            showToast('请先登录后查看详情并互动。', 'warning');
        });
    }

    async function initHome(currentAuth) {
        const postsContainer = document.getElementById('posts-container');
        const categoryFilters = document.getElementById('category-filters');
        const sortButtons = document.querySelectorAll('.sort-button');
        const searchInput = document.getElementById('search-input');
        const statPosts = document.getElementById('stat-posts');
        const statComments = document.getElementById('stat-comments');

        let currentCategory = 'All';
        let currentSort = 'recommended';
        let searchText = '';
        let postsCache = [];

        bindLockedActions(postsContainer);

        if (currentAuth.authenticated) {
            const { response, data } = await api('/forum/api/me/stats');
            if (response.ok && statPosts && statComments) {
                statPosts.textContent = data.posts;
                statComments.textContent = data.comments;
            }
        } else {
            if (statPosts) statPosts.textContent = '—';
            if (statComments) statComments.textContent = '—';
        }

        function getSortedPosts(items) {
            const list = [...items];
            if (currentSort === 'latest') {
                list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                return list;
            }

            list.sort((a, b) => {
                const scoreA = (a.likes || 0) * 2 + (a.comments_count || 0) * 2 + (a.views || 0) * 0.3;
                const scoreB = (b.likes || 0) * 2 + (b.comments_count || 0) * 2 + (b.views || 0) * 0.3;
                return scoreB - scoreA;
            });
            return list;
        }

        function renderPosts() {
            postsContainer.innerHTML = '';

            const filtered = postsCache
                .filter((post) => currentCategory === 'All' || post.category === currentCategory)
                .filter((post) => {
                    if (!searchText) return true;
                    const haystack = `${post.title} ${post.content}`.toLowerCase();
                    return haystack.includes(searchText.toLowerCase());
                });

            const sorted = getSortedPosts(filtered);
            if (!sorted.length) {
                renderEmptyState(postsContainer, '暂无帖子，快来发布第一个主题。');
                return;
            }

            sorted.forEach((post) => postsContainer.appendChild(renderPostCard(post)));
        }

        async function fetchPosts() {
            const { response, data } = await api('/forum/api/posts');
            if (!response.ok) {
                renderEmptyState(postsContainer, '帖子加载失败，请稍后重试。');
                return;
            }
            postsCache = data.posts || [];
            renderPosts();
        }

        categoryFilters.addEventListener('click', (event) => {
            const target = event.target.closest('.filter-button');
            if (!target) return;
            currentCategory = target.dataset.category;
            renderCategoryFilters(categoryFilters, currentCategory);
            renderPosts();
        });

        sortButtons.forEach((button) => {
            button.addEventListener('click', () => {
                currentSort = button.dataset.sort;
                sortButtons.forEach((node) => node.classList.toggle('active', node.dataset.sort === currentSort));
                renderPosts();
            });
        });

        searchInput?.addEventListener('input', (event) => {
            searchText = event.target.value.trim();
            renderPosts();
        });

        postsContainer.addEventListener('click', async (event) => {
            const likeButton = event.target.closest('.like-button[data-id]');
            if (likeButton) {
                const postId = Number(likeButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${postId}/like`, { method: 'POST' });
                if (!response.ok) {
                    showToast('请先登录后点赞。', 'warning');
                    return;
                }
                fetchPosts();
                return;
            }

            const favoriteButton = event.target.closest('.favorite-button[data-id]');
            if (favoriteButton) {
                const postId = Number(favoriteButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${postId}/favorite`, { method: 'POST' });
                if (!response.ok) {
                    showToast('请先登录后收藏。', 'warning');
                    return;
                }
                fetchPosts();
                return;
            }

            const postCard = event.target.closest('.post-card');
            if (!postCard) return;
            if (event.target.closest('a, button, input, select, textarea')) return;

            if (postCard.dataset.canViewDetail === '1') {
                location.href = `/forum/post/${postCard.dataset.postId}`;
            } else {
                showToast('请先登录后查看详情并互动。', 'warning');
            }
        });

        renderCategoryFilters(categoryFilters, currentCategory);
        fetchPosts();
    }

    async function initHot() {
        const hotList = document.getElementById('hot-list');
        const hotWindowButtons = document.querySelectorAll('[data-hot-window]');
        let currentWindow = '24h';

        bindLockedActions(hotList);

        const setActiveWindow = () => {
            hotWindowButtons.forEach((button) => {
                button.classList.toggle('active', button.dataset.hotWindow === currentWindow);
            });
        };

        function renderHot(posts) {
            hotList.innerHTML = '';
            if (!posts.length) {
                renderEmptyState(hotList, '当前窗口暂无热榜帖子。');
                return;
            }
            posts.forEach((post, index) => hotList.appendChild(renderPostCard(post, { showRank: true, rank: index + 1 })));
        }

        async function fetchHot() {
            const { response, data } = await api(`/forum/api/hot?window=${currentWindow}`);
            if (!response.ok) {
                renderEmptyState(hotList, '热榜加载失败，请稍后重试。');
                return;
            }
            renderHot(data.posts || []);
        }

        hotList.addEventListener('click', async (event) => {
            const likeButton = event.target.closest('.like-button[data-id]');
            if (likeButton) {
                const postId = Number(likeButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${postId}/like`, { method: 'POST' });
                if (!response.ok) {
                    showToast('请先登录后点赞。', 'warning');
                    return;
                }
                fetchHot();
                return;
            }

            const favoriteButton = event.target.closest('.favorite-button[data-id]');
            if (favoriteButton) {
                const postId = Number(favoriteButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${postId}/favorite`, { method: 'POST' });
                if (!response.ok) {
                    showToast('请先登录后收藏。', 'warning');
                    return;
                }
                fetchHot();
                return;
            }

            const postCard = event.target.closest('.post-card');
            if (!postCard) return;
            if (event.target.closest('a, button, input, select, textarea')) return;

            if (postCard.dataset.canViewDetail === '1') {
                location.href = `/forum/post/${postCard.dataset.postId}`;
            } else {
                showToast('请先登录后查看详情并互动。', 'warning');
            }
        });

        hotWindowButtons.forEach((button) => {
            button.addEventListener('click', () => {
                currentWindow = button.dataset.hotWindow;
                setActiveWindow();
                fetchHot();
            });
        });

        setActiveWindow();
        fetchHot();
    }

    function initNewPost() {
        const postTitleInput = document.getElementById('post-title');
        const postContentInput = document.getElementById('post-content');
        const postCategorySelect = document.getElementById('post-category');
        const postCounter = document.getElementById('post-counter');
        const submitPost = document.getElementById('submit-post');
        const cancelEdit = document.getElementById('cancel-edit');

        renderCategoryOptions(postCategorySelect);

        const updateCounter = () => {
            postCounter.textContent = `${postContentInput.value.length} chars`;
        };

        const resetForm = () => {
            postTitleInput.value = '';
            postContentInput.value = '';
            postCategorySelect.value = DEFAULT_CATEGORIES[1];
            updateCounter();
        };

        submitPost.addEventListener('click', async () => {
            const title = postTitleInput.value.trim();
            const content = postContentInput.value.trim();
            const category = postCategorySelect.value;

            if (!title || !content) {
                showToast('标题和内容不能为空。', 'warning');
                return;
            }

            const { response, data } = await api('/forum/api/posts', {
                method: 'POST',
                body: JSON.stringify({ title, content, category })
            });

            if (!response.ok) {
                showToast('发布失败，请先登录并重试。', 'error');
                return;
            }

            showToast('发布成功，正在跳转详情。', 'success');
            setTimeout(() => {
                location.href = `/forum/post/${data.id}`;
            }, 500);
        });

        cancelEdit.addEventListener('click', resetForm);
        postContentInput.addEventListener('input', updateCounter);
        resetForm();
    }

    async function initMePosts() {
        const container = document.getElementById('my-posts-container');

        const fetchPosts = async () => {
            const { response, data } = await api('/forum/api/me/posts');
            if (!response.ok) {
                renderEmptyState(container, '加载失败，请重新登录后重试。');
                return;
            }
            const posts = data.posts || [];
            container.innerHTML = '';
            if (!posts.length) {
                renderEmptyState(container, '你还没有发布帖子。');
                return;
            }

            posts.forEach((post) => {
                const card = renderPostCard(post);
                const actions = document.createElement('div');
                actions.className = 'post-actions-right';
                actions.innerHTML = `
                    <button class="icon-button delete-post" data-id="${post.id}">
                        <img src="/forum/assets/trash-outline.svg" alt="Delete">
                    </button>
                `;
                card.appendChild(actions);
                container.appendChild(card);
            });
        };

        container.addEventListener('click', async (event) => {
            const deleteButton = event.target.closest('.delete-post');
            if (deleteButton) {
                const postId = Number(deleteButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${postId}`, { method: 'DELETE' });
                if (!response.ok) {
                    showToast('删除失败，仅可删除自己发布的帖子。', 'warning');
                    return;
                }
                showToast('帖子已删除。', 'success');
                fetchPosts();
                return;
            }

            const postCard = event.target.closest('.post-card');
            if (!postCard) return;
            if (event.target.closest('a, button, input, select, textarea')) return;
            location.href = `/forum/post/${postCard.dataset.postId}`;
        });

        fetchPosts();
    }

    async function initMeFavorites() {
        const container = document.getElementById('my-favorites-container');

        const fetchFavorites = async () => {
            const { response, data } = await api('/forum/api/me/favorites');
            if (!response.ok) {
                renderEmptyState(container, '加载失败，请重新登录后重试。');
                return;
            }
            const posts = data.posts || [];
            container.innerHTML = '';
            if (!posts.length) {
                renderEmptyState(container, '你还没有收藏帖子。');
                return;
            }

            posts.forEach((post) => {
                const card = renderPostCard(post);
                container.appendChild(card);
            });
        };

        container.addEventListener('click', async (event) => {
            const favoriteButton = event.target.closest('.favorite-button[data-id]');
            if (favoriteButton) {
                const postId = Number(favoriteButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${postId}/favorite`, { method: 'POST' });
                if (!response.ok) {
                    showToast('收藏操作失败，请重试。', 'warning');
                    return;
                }
                fetchFavorites();
                return;
            }

            const postCard = event.target.closest('.post-card');
            if (!postCard) return;
            if (event.target.closest('a, button, input, select, textarea')) return;
            location.href = `/forum/post/${postCard.dataset.postId}`;
        });

        fetchFavorites();
    }

    async function initMeComments() {
        const container = document.getElementById('my-comments-container');

        const fetchComments = async () => {
            const { response, data } = await api('/forum/api/me/comments');
            if (!response.ok) {
                renderEmptyState(container, '加载失败，请重新登录后重试。');
                return;
            }
            const comments = data.comments || [];
            container.innerHTML = '';
            if (!comments.length) {
                renderEmptyState(container, '你还没有评论记录。');
                return;
            }

            comments.forEach((entry) => {
                const card = document.createElement('article');
                card.className = 'comment-card';
                card.innerHTML = `
                    <div class="comment-card-title">${escapeHtml(entry.post_title || '帖子已删除')}</div>
                    <div class="comment-card-content">${escapeHtml(entry.content)}</div>
                    <div class="comment-card-footer">
                        <span class="comment-time">${formatDate(entry.created_at)}</span>
                        <div class="comment-card-actions">
                            <a class="comment-action" href="/forum/post/${entry.post_id}">打开</a>
                            <button class="icon-button delete-comment" data-id="${entry.id}">
                                <img src="/forum/assets/trash-outline.svg" alt="Delete">
                            </button>
                        </div>
                    </div>
                `;
                container.appendChild(card);
            });
        };

        container.addEventListener('click', async (event) => {
            const deleteButton = event.target.closest('.delete-comment');
            if (!deleteButton) return;
            const commentId = Number(deleteButton.dataset.id);
            const { response } = await api(`/forum/api/comments/${commentId}`, { method: 'DELETE' });
            if (!response.ok) {
                showToast('删除失败，仅可删除自己的评论。', 'warning');
                return;
            }
            showToast('评论已删除。', 'success');
            fetchComments();
        });

        fetchComments();
    }

    async function initPostDetail() {
        const postId = Number(location.pathname.split('/').pop());
        const postDetail = document.getElementById('post-detail');
        const commentsList = document.getElementById('comments-list');
        const commentInput = document.getElementById('comment-input');
        const commentLimit = document.getElementById('comment-limit');
        const submitComment = document.getElementById('submit-comment');
        const sortButtons = document.querySelectorAll('[data-comment-sort]');

        let currentSort = 'latest';
        let floorMap = {};

        const updateCounter = () => {
            const length = commentInput.value.length;
            commentLimit.textContent = `${length}/299`;
            commentLimit.classList.toggle('warning', length > 240);
            commentLimit.classList.toggle('danger', length > 280);
        };

        const updateInlineCounter = (textarea, counter) => {
            if (!textarea || !counter) return;
            const length = textarea.value.length;
            counter.textContent = `${length}/299`;
            counter.classList.toggle('warning', length > 240);
            counter.classList.toggle('danger', length > 280);
        };

        const renderPost = (post) => {
            postDetail.innerHTML = `
                <div class="post-detail-header">
                    <div>
                        <h2>${escapeHtml(post.title)}</h2>
                        <div class="post-meta">${formatDate(post.created_at)} · ${escapeHtml(post.category || 'General')}</div>
                    </div>
                    <div class="post-detail-actions">
                        <button class="like-button ${post.liked ? 'liked' : ''}" data-id="${post.id}" aria-pressed="${Boolean(post.liked)}">
                            <img src="${getHeartIcon(post.liked)}" alt="Like">
                            <span>${Number(post.likes || 0)}</span>
                        </button>
                        <button class="favorite-button ${post.favorited ? 'favorited' : ''}" data-id="${post.id}" aria-pressed="${Boolean(post.favorited)}">
                            <img src="${getBookmarkIcon(post.favorited)}" alt="Favorite">
                            <span>${Number(post.favorites || 0)}</span>
                        </button>
                        <div class="meta-chip">${Number(post.views || 0)} 浏览</div>
                    </div>
                </div>
                <div class="post-detail-content">${escapeHtml(post.content)}</div>
            `;
        };

        const renderComments = (comments) => {
            commentsList.innerHTML = '';
            if (!comments.length) {
                renderEmptyState(commentsList, '暂无评论，成为第一个回复的人吧。');
                return;
            }

            floorMap = {};
            comments.forEach((comment, index) => {
                const floor = index + 1;
                floorMap[comment.id] = floor;
                const replies = comment.replies || [];

                const node = document.createElement('article');
                node.className = 'comment';
                node.innerHTML = `
                    <div class="comment-main">
                        <div class="comment-floor">#${floor}</div>
                        <div class="comment-body">
                            <div class="comment-content">${escapeHtml(comment.content)}</div>
                            <div class="comment-time">${formatDate(comment.created_at)}</div>
                        </div>
                    </div>
                    <div class="comment-actions">
                        <button class="icon-button reply-comment" data-id="${comment.id}"><img src="/forum/assets/reply-outline.svg" alt="Reply"></button>
                        <button class="icon-button like-comment ${comment.liked ? 'liked' : ''}" data-id="${comment.id}" aria-pressed="${Boolean(comment.liked)}"><img src="${getHeartIcon(comment.liked)}" alt="Like"></button>
                        <span class="comment-like-count">${Number(comment.likes || 0)}</span>
                        ${comment.can_delete ? `<button class="icon-button delete-comment" data-id="${comment.id}"><img src="/forum/assets/trash-outline.svg" alt="Delete"></button>` : ''}
                    </div>
                    <div class="inline-reply" data-reply-for="${comment.id}">
                        <textarea class="inline-reply-input" data-id="${comment.id}" placeholder="回复 #${floor}，控制在 5-299 字"></textarea>
                        <div class="inline-reply-toolbar">
                            <span class="comment-limit" data-limit-for="${comment.id}">0/299</span>
                            <div class="comment-actions">
                                <button class="ghost-button cancel-inline-reply" data-id="${comment.id}">取消</button>
                                <button class="primary-button submit-inline-reply" data-id="${comment.id}">回复</button>
                            </div>
                        </div>
                    </div>
                `;

                if (replies.length) {
                    const repliesNode = document.createElement('div');
                    repliesNode.className = 'comment-replies';
                    replies.forEach((reply) => {
                        repliesNode.innerHTML += `
                            <div class="comment-reply-item">
                                <div class="reply-meta">回复 #${floor} · ${formatDate(reply.created_at)}</div>
                                <div class="reply-content">${escapeHtml(reply.content)}</div>
                            </div>
                        `;
                    });
                    node.appendChild(repliesNode);
                }

                commentsList.appendChild(node);
            });
        };

        const fetchPost = async () => {
            const { response, data } = await api(`/forum/api/posts/${postId}`);
            if (!response.ok) {
                renderEmptyState(postDetail, '帖子不存在，或你尚未登录。');
                return false;
            }
            renderPost(data.post);
            return true;
        };

        const fetchComments = async () => {
            const { response, data } = await api(`/forum/api/posts/${postId}/comments?sort=${currentSort}`);
            if (!response.ok) {
                renderEmptyState(commentsList, '评论加载失败，请稍后重试。');
                return;
            }
            renderComments(data.comments || []);
        };

        sortButtons.forEach((button) => {
            button.addEventListener('click', () => {
                currentSort = button.dataset.commentSort;
                sortButtons.forEach((node) => node.classList.toggle('active', node.dataset.commentSort === currentSort));
                fetchComments();
            });
        });

        commentInput.addEventListener('input', updateCounter);

        commentsList.addEventListener('click', async (event) => {
            const replyButton = event.target.closest('.reply-comment');
            if (replyButton) {
                const id = Number(replyButton.dataset.id);
                commentsList.querySelectorAll('.inline-reply').forEach((node) => node.classList.remove('visible'));
                const replyBox = commentsList.querySelector(`.inline-reply[data-reply-for="${id}"]`);
                if (replyBox) {
                    replyBox.classList.add('visible');
                    const textarea = replyBox.querySelector('.inline-reply-input');
                    const counter = replyBox.querySelector(`[data-limit-for="${id}"]`);
                    updateInlineCounter(textarea, counter);
                    textarea?.focus();
                }
                return;
            }

            const cancelInline = event.target.closest('.cancel-inline-reply');
            if (cancelInline) {
                const id = cancelInline.dataset.id;
                const replyBox = commentsList.querySelector(`.inline-reply[data-reply-for="${id}"]`);
                if (replyBox) {
                    const textarea = replyBox.querySelector('.inline-reply-input');
                    const counter = replyBox.querySelector(`[data-limit-for="${id}"]`);
                    if (textarea) textarea.value = '';
                    updateInlineCounter(textarea, counter);
                    replyBox.classList.remove('visible');
                }
                return;
            }

            const submitInline = event.target.closest('.submit-inline-reply');
            if (submitInline) {
                const id = Number(submitInline.dataset.id);
                const replyBox = commentsList.querySelector(`.inline-reply[data-reply-for="${id}"]`);
                const textarea = replyBox?.querySelector('.inline-reply-input');
                const content = textarea?.value.trim() || '';
                if (!content) {
                    showToast('回复不能为空。', 'warning');
                    return;
                }
                if (content.length < 5 || content.length > 299) {
                    showToast('回复需在 5-299 字之间。', 'warning');
                    return;
                }
                const { response, data } = await api(`/forum/api/posts/${postId}/comments`, {
                    method: 'POST',
                    body: JSON.stringify({ content, parent_id: id })
                });
                if (!response.ok) {
                    const message = data?.error === 'COMMENT_LENGTH_INVALID'
                        ? '回复长度需在 5-299 字之间。'
                        : '回复失败，请稍后重试。';
                    showToast(message, 'error');
                    return;
                }
                if (textarea) textarea.value = '';
                const counter = replyBox?.querySelector(`[data-limit-for="${id}"]`);
                updateInlineCounter(textarea, counter);
                replyBox?.classList.remove('visible');
                showToast('回复已发布。', 'success');
                fetchComments();
                return;
            }

            const likeButton = event.target.closest('.like-comment');
            if (likeButton) {
                const id = Number(likeButton.dataset.id);
                const { response } = await api(`/forum/api/comments/${id}/like`, { method: 'POST' });
                if (!response.ok) {
                    showToast('点赞失败，请重试。', 'warning');
                    return;
                }
                fetchComments();
                return;
            }

            const deleteButton = event.target.closest('.delete-comment');
            if (deleteButton) {
                const id = Number(deleteButton.dataset.id);
                const { response } = await api(`/forum/api/comments/${id}`, { method: 'DELETE' });
                if (!response.ok) {
                    showToast('删除失败，仅可删除自己的评论。', 'warning');
                    return;
                }
                showToast('评论已删除。', 'success');
                fetchComments();
            }
        });

        commentsList.addEventListener('input', (event) => {
            const input = event.target.closest('.inline-reply-input');
            if (!input) return;
            const id = input.dataset.id;
            const counter = commentsList.querySelector(`[data-limit-for="${id}"]`);
            updateInlineCounter(input, counter);
        });

        postDetail.addEventListener('click', async (event) => {
            const likeButton = event.target.closest('.like-button[data-id]');
            if (likeButton) {
                const id = Number(likeButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${id}/like`, { method: 'POST' });
                if (!response.ok) {
                    showToast('点赞失败，请重试。', 'warning');
                    return;
                }
                fetchPost();
                return;
            }

            const favoriteButton = event.target.closest('.favorite-button[data-id]');
            if (favoriteButton) {
                const id = Number(favoriteButton.dataset.id);
                const { response } = await api(`/forum/api/posts/${id}/favorite`, { method: 'POST' });
                if (!response.ok) {
                    showToast('收藏失败，请重试。', 'warning');
                    return;
                }
                fetchPost();
            }
        });

        submitComment.addEventListener('click', async () => {
            const content = commentInput.value.trim();
            if (!content) {
                showToast('评论不能为空。', 'warning');
                return;
            }
            if (content.length < 5) {
                showToast('评论需至少 5 字。', 'warning');
                return;
            }
            if (content.length > 299) {
                showToast('评论需不超过 299 字。', 'warning');
                return;
            }

            const { response, data } = await api(`/forum/api/posts/${postId}/comments`, {
                method: 'POST',
                body: JSON.stringify({ content })
            });

            if (!response.ok) {
                const message = data?.error === 'COMMENT_LENGTH_INVALID'
                    ? '评论长度需在 5-299 字之间。'
                    : '评论失败，请稍后重试。';
                showToast(message, 'error');
                return;
            }

            commentInput.value = '';
            updateCounter();
            showToast('评论已发布。', 'success');
            fetchComments();
        });

        await api(`/forum/api/posts/${postId}/view`, { method: 'POST' });
        const ok = await fetchPost();
        if (ok) fetchComments();
        updateCounter();
    }

    function initLogin() {
        const loginInput = document.getElementById('login-username');
        const password = document.getElementById('login-password');
        const submit = document.getElementById('login-submit');

        submit.addEventListener('click', async () => {
            const payload = {
                login: loginInput.value.trim(),
                password: password.value
            };
            const { response, data } = await api('/forum/api/auth/login', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                showToast(data?.error === 'INVALID_CREDENTIALS' ? '用户名/邮箱或密码错误。' : '登录失败。', 'error');
                return;
            }
            showToast('登录成功，正在跳转。', 'success');
            setTimeout(() => (location.href = '/forum/'), 400);
        });
    }

    function initRegister() {
        const inviteCode = document.getElementById('register-invite');
        const username = document.getElementById('register-username');
        const email = document.getElementById('register-email');
        const password = document.getElementById('register-password');
        const otp = document.getElementById('register-otp');
        const requestOtpButton = document.getElementById('register-request-otp');
        const submit = document.getElementById('register-submit');

        requestOtpButton?.addEventListener('click', async () => {
            const payload = {
                inviteCode: inviteCode.value.trim(),
                username: username.value.trim(),
                email: email.value.trim(),
                password: password.value
            };
            const { response, data } = await api('/forum/api/auth/register/request-otp', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                const map = {
                    INVALID_INVITE_CODE: '邀请码无效。',
                    USERNAME_EXISTS: '用户名已存在。',
                    EMAIL_EXISTS: '邮箱已被注册。',
                    INVALID_USERNAME: '用户名仅支持 3-24 位字母、数字或下划线。',
                    INVALID_EMAIL: '邮箱格式不正确。',
                    PASSWORD_TOO_SHORT: '密码至少 6 位。',
                    MISSING_FIELDS: '请填写邀请码、用户名、邮箱和密码。'
                };
                showToast(map[data?.error] || '发送 OTP 失败。', 'error');
                return;
            }

            if (data?.devOtp) {
                showToast(`开发模式 OTP：${data.devOtp}`, 'warning');
            } else {
                showToast('OTP 已发送到邮箱，请查收。', 'success');
            }
        });

        submit.addEventListener('click', async () => {
            const payload = {
                email: email.value.trim(),
                otp: otp.value.trim()
            };
            const { response, data } = await api('/forum/api/auth/register/verify-otp', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                const map = {
                    OTP_INVALID_OR_EXPIRED: 'OTP 无效或已过期，请重新发送。',
                    USERNAME_EXISTS: '用户名已存在，请更换后重新发送 OTP。',
                    EMAIL_EXISTS: '邮箱已被注册，请直接登录。',
                    MISSING_FIELDS: '请填写邮箱和 OTP。'
                };
                showToast(map[data?.error] || '注册失败。', 'error');
                return;
            }
            showToast('注册成功，正在进入论坛。', 'success');
            setTimeout(() => (location.href = '/forum/'), 500);
        });
    }
});
