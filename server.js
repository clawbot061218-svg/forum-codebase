const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');

const app = express();
const port = 3000;

const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_CATEGORY = 'General';
const SESSION_COOKIE_NAME = 'forum_session';
const INVITE_CODE = process.env.FORUM_INVITE_CODE || 'INVITE-ONLY-2026';
const OTP_TTL_MINUTES = Number(process.env.FORUM_OTP_TTL_MINUTES || 10);
const OTP_DEV_MODE = process.env.FORUM_OTP_DEV_MODE !== '0';

const FORUM_PAGE_MAP = {
    '/': 'index.html',
    '/forum': 'index.html',
    '/forum/': 'index.html',
    '/forum/hot': 'hot.html',
    '/forum/new': 'new.html',
    '/forum/me/posts': 'me-posts.html',
    '/forum/me/comments': 'me-comments.html',
    '/forum/me/favorites': 'me-favorites.html',
    '/forum/login': 'login.html',
    '/forum/register': 'register.html'
};

app.use(express.json());

const db = new sqlite3.Database('forum.db', (err) => {
    if (err) {
        console.error(err.message);
    }
    console.log('Connected to forum.db');
});

function parseCookies(cookieHeader = '') {
    return cookieHeader
        .split(';')
        .map(part => part.trim())
        .filter(Boolean)
        .reduce((acc, part) => {
            const idx = part.indexOf('=');
            if (idx <= 0) return acc;
            const key = part.slice(0, idx);
            const value = decodeURIComponent(part.slice(idx + 1));
            acc[key] = value;
            return acc;
        }, {});
}

function hashPassword(password) {
    return crypto.createHash('sha256').update(String(password)).digest('hex');
}

function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function generateOtpCode() {
    return String(Math.floor(100000 + Math.random() * 900000));
}

function createSession(userId, callback) {
    const token = crypto.randomBytes(24).toString('hex');
    db.run(
        `INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 day'))`,
        [token, userId],
        (err) => callback(err, token)
    );
}

function setSessionCookie(res, token) {
    res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
    );
}

function clearSessionCookie(res) {
    res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function ensureColumn(tableName, columnName, columnDef) {
    db.all(`PRAGMA table_info(${tableName})`, (err, columns = []) => {
        if (err) {
            console.error(err.message);
            return;
        }
        const exists = columns.some((column) => column.name === columnName);
        if (!exists) {
            db.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`, (alterErr) => {
                if (alterErr) {
                    console.error(alterErr.message);
                }
            });
        }
    });
}

function summarizeText(text, maxLength = 120) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLength) return clean;
    return `${clean.slice(0, maxLength)}…`;
}


function seedUser({ username, email, password, role = 'user' }) {
    const passwordHash = hashPassword(password);
    db.get('SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1', [username, email], (err, row) => {
        if (err) {
            console.error(err.message);
            return;
        }
        if (row) {
            db.run('UPDATE users SET email = ?, password_hash = ?, role = ? WHERE id = ?', [email, passwordHash, role, row.id], (updateErr) => {
                if (updateErr) {
                    console.error(updateErr.message);
                }
            });
            return;
        }
        db.run('INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)', [username, email, passwordHash, role], (insertErr) => {
            if (insertErr) {
                console.error(insertErr.message);
            }
        });
    });
}

function serializePost(row, options = {}) {
    const { summary = false } = options;
    return {
        id: row.id,
        title: row.title,
        content: summary ? summarizeText(row.content, 140) : row.content,
        category: row.category || DEFAULT_CATEGORY,
        likes: row.likes || 0,
        liked: Boolean(row.liked),
        favorites: row.favorites || 0,
        favorited: Boolean(row.favorited),
        views: row.views || 0,
        created_at: row.created_at,
        comments_count: row.comments_count || 0,
        hot_score: row.hot_score,
        can_view_detail: !summary
    };
}

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS registration_otps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        otp_code TEXT NOT NULL,
        invite_code TEXT NOT NULL,
        expires_at DATETIME NOT NULL,
        consumed INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT DEFAULT '${DEFAULT_CATEGORY}',
        likes INTEGER DEFAULT 0,
        views INTEGER DEFAULT 0,
        source_url TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        post_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        parent_id INTEGER,
        likes INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (post_id) REFERENCES posts (id),
        FOREIGN KEY (user_id) REFERENCES users (id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS post_likes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(post_id, user_id),
        FOREIGN KEY (post_id) REFERENCES posts(id),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS post_favorites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(post_id, user_id),
        FOREIGN KEY (post_id) REFERENCES posts(id),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS comment_likes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        comment_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(comment_id, user_id),
        FOREIGN KEY (comment_id) REFERENCES comments(id),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run('ALTER TABLE users ADD COLUMN email TEXT', (userEmailErr) => {
        if (userEmailErr && !String(userEmailErr.message || '').includes('duplicate column name')) {
            console.error(userEmailErr.message);
        }
        db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(email)', (indexErr) => {
            if (indexErr) {
                console.error(indexErr.message);
            }
        });
    });

    db.run('ALTER TABLE users ADD COLUMN role TEXT DEFAULT "user"', (roleErr) => {
        if (roleErr && !String(roleErr.message || '').includes('duplicate column name')) {
            console.error(roleErr.message);
        }
        db.run("UPDATE users SET role = 'user' WHERE role IS NULL", (updateErr) => {
            if (updateErr && !String(updateErr.message || '').includes('no such column')) {
                console.error(updateErr.message);
            }
        });
    });

    ensureColumn('posts', 'user_id', 'INTEGER');
    ensureColumn('posts', 'category', `TEXT DEFAULT '${DEFAULT_CATEGORY}'`);
    ensureColumn('posts', 'views', 'INTEGER DEFAULT 0');
    ensureColumn('posts', 'source_url', 'TEXT');

    ensureColumn('comments', 'user_id', 'INTEGER');
    ensureColumn('comments', 'parent_id', 'INTEGER');
    ensureColumn('comments', 'likes', 'INTEGER DEFAULT 0');

    db.run('CREATE INDEX IF NOT EXISTS idx_registration_otps_email ON registration_otps(email)', (otpIdxErr) => {
        if (otpIdxErr) {
            console.error(otpIdxErr.message);
        }
    });

    db.run('CREATE INDEX IF NOT EXISTS idx_post_likes_post ON post_likes(post_id)', (postLikeIdxErr) => {
        if (postLikeIdxErr) {
            console.error(postLikeIdxErr.message);
        }
    });
    db.run('CREATE INDEX IF NOT EXISTS idx_post_likes_user ON post_likes(user_id)', (postLikeUserIdxErr) => {
        if (postLikeUserIdxErr) {
            console.error(postLikeUserIdxErr.message);
        }
    });
    db.run('CREATE INDEX IF NOT EXISTS idx_post_favorites_post ON post_favorites(post_id)', (favoritePostIdxErr) => {
        if (favoritePostIdxErr) {
            console.error(favoritePostIdxErr.message);
        }
    });
    db.run('CREATE INDEX IF NOT EXISTS idx_post_favorites_user ON post_favorites(user_id)', (favoriteUserIdxErr) => {
        if (favoriteUserIdxErr) {
            console.error(favoriteUserIdxErr.message);
        }
    });
    db.run('CREATE INDEX IF NOT EXISTS idx_comment_likes_comment ON comment_likes(comment_id)', (commentLikeIdxErr) => {
        if (commentLikeIdxErr) {
            console.error(commentLikeIdxErr.message);
        }
    });
    db.run('CREATE INDEX IF NOT EXISTS idx_comment_likes_user ON comment_likes(user_id)', (commentLikeUserIdxErr) => {
        if (commentLikeUserIdxErr) {
            console.error(commentLikeUserIdxErr.message);
        }
    });

    seedUser({ username: 'test_user', email: 'test_user@example.com', password: 'TestPass123!', role: 'user' });
    seedUser({ username: 'admin_user', email: 'admin_user@example.com', password: 'AdminPass123!', role: 'admin' });
});

app.use((req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    req.user = null;
    req.sessionToken = token || null;

    if (!token) {
        next();
        return;
    }

    db.get(
        `SELECT u.id, u.username, u.email
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND datetime(s.expires_at) > datetime('now')`,
        [token],
        (err, row) => {
            if (err) {
                console.error(err.message);
                next();
                return;
            }
            if (row) {
                req.user = { id: row.id, username: row.username, email: row.email, role: row.role };
            }
            next();
        }
    );
});

function requireAuth(req, res, next) {
    if (!req.user) {
        res.status(401).json({ error: 'LOGIN_REQUIRED' });
        return;
    }
    next();
}

app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
        req.url = `/forum${req.url}`;
        next();
        return;
    }

    const aliasPages = new Set(['/hot', '/new', '/login', '/register', '/me/posts', '/me/comments', '/me/favorites']);
    if (aliasPages.has(req.path) || req.path.startsWith('/post/')) {
        req.url = `/forum${req.url}`;
    }

    next();
});

app.get('/forum/api/health', (req, res) => {
    res.status(200).send('OK');
});

app.get('/forum/api/auth/me', (req, res) => {
    res.json({
        authenticated: Boolean(req.user),
        user: req.user,
        inviteOnly: true
    });
});

app.post('/forum/api/auth/register', (req, res) => {
    res.status(400).json({ error: 'OTP_REQUIRED_USE_REQUEST_VERIFY' });
});

app.post('/forum/api/auth/register/request-otp', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const inviteCode = String(req.body?.inviteCode || '').trim();

    if (!username || !email || !password || !inviteCode) {
        res.status(400).json({ error: 'MISSING_FIELDS' });
        return;
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
        res.status(400).json({ error: 'INVALID_USERNAME' });
        return;
    }
    if (!isValidEmail(email)) {
        res.status(400).json({ error: 'INVALID_EMAIL' });
        return;
    }
    if (password.length < 6) {
        res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
        return;
    }
    if (inviteCode !== INVITE_CODE) {
        res.status(403).json({ error: 'INVALID_INVITE_CODE' });
        return;
    }

    db.get('SELECT id FROM users WHERE username = ?', [username], (userErr, userRow) => {
        if (userErr) {
            res.status(500).json({ error: userErr.message });
            return;
        }
        if (userRow) {
            res.status(409).json({ error: 'USERNAME_EXISTS' });
            return;
        }

        db.get('SELECT id FROM users WHERE email = ?', [email], (mailErr, mailRow) => {
            if (mailErr) {
                res.status(500).json({ error: mailErr.message });
                return;
            }
            if (mailRow) {
                res.status(409).json({ error: 'EMAIL_EXISTS' });
                return;
            }

            const otpCode = generateOtpCode();
            const passwordHash = hashPassword(password);
            db.run(
                'DELETE FROM registration_otps WHERE email = ? OR username = ?',
                [email, username],
                (deleteErr) => {
                    if (deleteErr) {
                        res.status(500).json({ error: deleteErr.message });
                        return;
                    }

                    db.run(
                        `INSERT INTO registration_otps (email, username, password_hash, otp_code, invite_code, expires_at)
                         VALUES (?, ?, ?, ?, ?, datetime('now', ?))`,
                        [email, username, passwordHash, otpCode, inviteCode, `+${OTP_TTL_MINUTES} minutes`],
                        (insertErr) => {
                            if (insertErr) {
                                res.status(500).json({ error: insertErr.message });
                                return;
                            }

                            console.log(`[FORUM_OTP] email=${email} otp=${otpCode} ttl=${OTP_TTL_MINUTES}m`);

                            const payload = {
                                ok: true,
                                otpSent: true,
                                ttlMinutes: OTP_TTL_MINUTES
                            };
                            if (OTP_DEV_MODE) {
                                payload.devOtp = otpCode;
                            }
                            res.json(payload);
                        }
                    );
                }
            );
        });
    });
});

app.post('/forum/api/auth/register/verify-otp', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const otpCode = String(req.body?.otp || '').trim();

    if (!email || !otpCode) {
        res.status(400).json({ error: 'MISSING_FIELDS' });
        return;
    }

    db.get(
        `SELECT * FROM registration_otps
         WHERE email = ? AND otp_code = ? AND consumed = 0 AND datetime(expires_at) > datetime('now')
         ORDER BY id DESC LIMIT 1`,
        [email, otpCode],
        (otpErr, otpRow) => {
            if (otpErr) {
                res.status(500).json({ error: otpErr.message });
                return;
            }
            if (!otpRow) {
                res.status(400).json({ error: 'OTP_INVALID_OR_EXPIRED' });
                return;
            }

            db.get(
                'SELECT id, username, email FROM users WHERE username = ? OR email = ?',
                [otpRow.username, otpRow.email],
                (checkErr, existing) => {
                    if (checkErr) {
                        res.status(500).json({ error: checkErr.message });
                        return;
                    }
                    if (existing) {
                        const conflict = existing.username === otpRow.username ? 'USERNAME_EXISTS' : 'EMAIL_EXISTS';
                        res.status(409).json({ error: conflict });
                        return;
                    }

                    db.run(
                        'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
                        [otpRow.username, otpRow.email, otpRow.password_hash],
                        function insertUser(insertErr) {
                            if (insertErr) {
                                res.status(500).json({ error: insertErr.message });
                                return;
                            }

                            db.run('UPDATE registration_otps SET consumed = 1 WHERE id = ?', [otpRow.id]);

                            createSession(this.lastID, (sessionErr, token) => {
                                if (sessionErr) {
                                    res.status(500).json({ error: sessionErr.message });
                                    return;
                                }
                                setSessionCookie(res, token);
                                res.json({
                                    ok: true,
                                    user: { id: this.lastID, username: otpRow.username, email: otpRow.email }
                                });
                            });
                        }
                    );
                }
            );
        }
    );
});

app.post('/forum/api/auth/login', (req, res) => {
    const login = String(req.body?.login || req.body?.username || req.body?.email || '').trim();
    const password = String(req.body?.password || '');

    if (!login || !password) {
        res.status(400).json({ error: 'MISSING_FIELDS' });
        return;
    }

    db.get(
        'SELECT id, username, email, password_hash, role FROM users WHERE username = ? OR email = ? LIMIT 1',
        [login, login.toLowerCase()],
        (err, row) => {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            if (!row || row.password_hash !== hashPassword(password)) {
                res.status(401).json({ error: 'INVALID_CREDENTIALS' });
                return;
            }

            createSession(row.id, (sessionErr, token) => {
                if (sessionErr) {
                    res.status(500).json({ error: sessionErr.message });
                    return;
                }
                setSessionCookie(res, token);
                res.json({ ok: true, user: { id: row.id, username: row.username, email: row.email, role: row.role } });
            });
        }
    );
});

app.post('/forum/api/auth/logout', (req, res) => {
    if (req.sessionToken) {
        db.run('DELETE FROM sessions WHERE token = ?', [req.sessionToken], () => {
            clearSessionCookie(res);
            res.json({ ok: true });
        });
        return;
    }
    clearSessionCookie(res);
    res.json({ ok: true });
});

app.get('/forum/api/posts', (req, res) => {
    const { category } = req.query;
    const params = [];

    const likedSelect = req.user
        ? ', EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked'
        : ', 0 AS liked';
    const favoritedSelect = req.user
        ? ', EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited'
        : ', 0 AS favorited';

    let query = `
        SELECT p.*, 
            (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM post_favorites pf WHERE pf.post_id = p.id) AS favorites,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.parent_id IS NULL) AS comments_count
            ${likedSelect}
            ${favoritedSelect}
        FROM posts p
    `;

    if (category && category !== 'All') {
        query += ' WHERE p.category = ?';
        params.push(category);
    }

    if (req.user) {
        params.unshift(req.user.id, req.user.id);
    }

    query += ' ORDER BY p.created_at DESC';

    db.all(query, params, (err, rows = []) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        const summaryMode = !req.user;
        res.json({ posts: rows.map((row) => serializePost(row, { summary: summaryMode })) });
    });
});

app.get('/forum/api/hot', (req, res) => {
    const windowParam = (req.query.window || '24h').toLowerCase();
    const windowMap = {
        '24h': '-1 day',
        '7d': '-7 day',
        '30d': '-30 day'
    };
    const windowValue = windowMap[windowParam] || windowMap['24h'];

    const likedSelect = req.user
        ? ', EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked'
        : ', 0 AS liked';
    const favoritedSelect = req.user
        ? ', EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited'
        : ', 0 AS favorited';

    const query = `
        SELECT p.*,
            (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM post_favorites pf WHERE pf.post_id = p.id) AS favorites,
            COUNT(c.id) AS comments_count,
            (
                ((SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) * 3) + (COUNT(c.id) * 2) + (p.views * 0.2)
            ) / (1 + ((julianday('now') - julianday(p.created_at)) * 24) / 12) AS hot_score
            ${likedSelect}
            ${favoritedSelect}
        FROM posts p
        LEFT JOIN comments c ON c.post_id = p.id AND c.parent_id IS NULL
        WHERE p.created_at >= datetime('now', ?)
        GROUP BY p.id
        ORDER BY hot_score DESC
        LIMIT 50
    `;

    const hotParams = req.user ? [req.user.id, req.user.id, windowValue] : [windowValue];
    db.all(query, hotParams, (err, rows = []) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        const summaryMode = !req.user;
        res.json({ posts: rows.map((row) => serializePost(row, { summary: summaryMode })), window: windowParam });
    });
});

app.get('/forum/api/posts/:id', requireAuth, (req, res) => {
    db.get(
        `SELECT p.*, 
            (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM post_favorites pf WHERE pf.post_id = p.id) AS favorites,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.parent_id IS NULL) AS comments_count,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked,
            EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited
         FROM posts p
         WHERE p.id = ?`,
        [req.user.id, req.user.id, req.params.id],
        (err, row) => {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            if (!row) {
                res.status(404).json({ error: 'POST_NOT_FOUND' });
                return;
            }
            res.json({ post: serializePost(row, { summary: false }) });
        }
    );
});

app.post('/forum/api/posts', requireAuth, (req, res) => {
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const sourceUrl = req.body?.source_url || null;
    const category = String(req.body?.category || DEFAULT_CATEGORY).trim() || DEFAULT_CATEGORY;

    if (!title || !content) {
        res.status(400).json({ error: 'MISSING_FIELDS' });
        return;
    }

    db.run(
        `INSERT INTO posts (user_id, title, content, source_url, category) VALUES (?, ?, ?, ?, ?)`,
        [req.user.id, title, content, sourceUrl, category],
        function insertPost(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.json({ id: this.lastID });
        }
    );
});

app.put('/forum/api/posts/:id', requireAuth, (req, res) => {
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const category = String(req.body?.category || DEFAULT_CATEGORY).trim() || DEFAULT_CATEGORY;

    if (!title || !content) {
        res.status(400).json({ error: 'MISSING_FIELDS' });
        return;
    }

    db.run(
        `UPDATE posts SET title = ?, content = ?, category = ? WHERE id = ? AND user_id = ?`,
        [title, content, category, req.params.id, req.user.id],
        function updatePost(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            if (!this.changes) {
                res.status(403).json({ error: 'NO_PERMISSION_OR_NOT_FOUND' });
                return;
            }
            res.json({ changes: this.changes });
        }
    );
});

function refreshPostLikes(postId, callback) {
    db.get('SELECT COUNT(*) AS count FROM post_likes WHERE post_id = ?', [postId], (err, row) => {
        if (err) {
            callback(err);
            return;
        }
        const count = row?.count || 0;
        db.run('UPDATE posts SET likes = ? WHERE id = ?', [count, postId], (updateErr) => {
            callback(updateErr, count);
        });
    });
}

function refreshCommentLikes(commentId, callback) {
    db.get('SELECT COUNT(*) AS count FROM comment_likes WHERE comment_id = ?', [commentId], (err, row) => {
        if (err) {
            callback(err);
            return;
        }
        const count = row?.count || 0;
        db.run('UPDATE comments SET likes = ? WHERE id = ?', [count, commentId], (updateErr) => {
            callback(updateErr, count);
        });
    });
}

function refreshPostFavorites(postId, callback) {
    db.get('SELECT COUNT(*) AS count FROM post_favorites WHERE post_id = ?', [postId], (err, row) => {
        if (err) {
            callback(err);
            return;
        }
        const count = row?.count || 0;
        callback(null, count);
    });
}

app.post('/forum/api/posts/:id/like', requireAuth, (req, res) => {
    const postId = Number(req.params.id);
    db.get('SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?', [postId, req.user.id], (checkErr, row) => {
        if (checkErr) {
            res.status(500).json({ error: checkErr.message });
            return;
        }
        if (row) {
            db.run('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?', [postId, req.user.id], (deleteErr) => {
                if (deleteErr) {
                    res.status(500).json({ error: deleteErr.message });
                    return;
                }
                refreshPostLikes(postId, (refreshErr, count) => {
                    if (refreshErr) {
                        res.status(500).json({ error: refreshErr.message });
                        return;
                    }
                    res.json({ liked: false, likes: count });
                });
            });
            return;
        }
        db.run('INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)', [postId, req.user.id], (insertErr) => {
            if (insertErr) {
                res.status(500).json({ error: insertErr.message });
                return;
            }
            refreshPostLikes(postId, (refreshErr, count) => {
                if (refreshErr) {
                    res.status(500).json({ error: refreshErr.message });
                    return;
                }
                res.json({ liked: true, likes: count });
            });
        });
    });
});

app.post('/forum/api/posts/:id/favorite', requireAuth, (req, res) => {
    const postId = Number(req.params.id);
    db.get('SELECT id FROM post_favorites WHERE post_id = ? AND user_id = ?', [postId, req.user.id], (checkErr, row) => {
        if (checkErr) {
            res.status(500).json({ error: checkErr.message });
            return;
        }
        if (row) {
            db.run('DELETE FROM post_favorites WHERE post_id = ? AND user_id = ?', [postId, req.user.id], (deleteErr) => {
                if (deleteErr) {
                    res.status(500).json({ error: deleteErr.message });
                    return;
                }
                refreshPostFavorites(postId, (refreshErr, count) => {
                    if (refreshErr) {
                        res.status(500).json({ error: refreshErr.message });
                        return;
                    }
                    res.json({ favorited: false, favorites: count });
                });
            });
            return;
        }
        db.run('INSERT INTO post_favorites (post_id, user_id) VALUES (?, ?)', [postId, req.user.id], (insertErr) => {
            if (insertErr) {
                res.status(500).json({ error: insertErr.message });
                return;
            }
            refreshPostFavorites(postId, (refreshErr, count) => {
                if (refreshErr) {
                    res.status(500).json({ error: refreshErr.message });
                    return;
                }
                res.json({ favorited: true, favorites: count });
            });
        });
    });
});

app.post('/forum/api/posts/:id/view', (req, res) => {
    db.run('UPDATE posts SET views = views + 1 WHERE id = ?', [req.params.id], function viewPost(err) {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        res.json({ changes: this.changes });
    });
});

app.delete('/forum/api/posts/:id', requireAuth, (req, res) => {
    db.run('DELETE FROM posts WHERE id = ? AND user_id = ?', [req.params.id, req.user.id], function deletePost(err) {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        if (!this.changes) {
            res.status(403).json({ error: 'NO_PERMISSION_OR_NOT_FOUND' });
            return;
        }
        res.json({ deleted: this.changes });
    });
});

app.get('/forum/api/posts/:id/comments', requireAuth, (req, res) => {
    const sort = (req.query.sort || 'latest').toLowerCase();
    const orderClause = sort === 'hot'
        ? 'hot_score DESC, created_at DESC'
        : 'created_at DESC';

    const parentQuery = `
        SELECT c.*, 
            (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS likes,
            (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS reply_count,
            ((SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) * 2 + (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id)) AS hot_score,
            EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) AS liked
        FROM comments c
        WHERE c.post_id = ? AND c.parent_id IS NULL
        ORDER BY ${orderClause}
    `;

    db.all(parentQuery, [req.user.id, req.params.id], (err, parentRows = []) => {
        if (err) {
            res.status(500).json({ error: err.message });
            return;
        }
        db.all(
            'SELECT *, (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = comments.id) AS likes FROM comments WHERE post_id = ? AND parent_id IS NOT NULL ORDER BY created_at ASC',
            [req.params.id],
            (replyErr, replyRows = []) => {
                if (replyErr) {
                    res.status(500).json({ error: replyErr.message });
                    return;
                }

                const replyMap = replyRows.reduce((acc, reply) => {
                    acc[reply.parent_id] = acc[reply.parent_id] || [];
                    acc[reply.parent_id].push(reply);
                    return acc;
                }, {});

                const comments = parentRows.map((row) => ({
                    id: row.id,
                    post_id: row.post_id,
                    content: row.content,
                    parent_id: row.parent_id,
                    user_id: row.user_id,
                    likes: row.likes,
                    liked: Boolean(row.liked),
                    created_at: row.created_at,
                    reply_count: row.reply_count,
                    can_delete: row.user_id === req.user.id,
                    replies: (replyMap[row.id] || []).map((reply) => ({
                        id: reply.id,
                        content: reply.content,
                        parent_id: reply.parent_id,
                        user_id: reply.user_id,
                        likes: reply.likes,
                        created_at: reply.created_at,
                        can_delete: reply.user_id === req.user.id
                    }))
                }));

                res.json({ comments, sort });
            }
        );
    });
});

app.post('/forum/api/posts/:id/comments', requireAuth, (req, res) => {
    const content = String(req.body?.content || '').trim();
    const parentId = req.body?.parent_id ? Number(req.body.parent_id) : null;

    if (content.length < 5 || content.length >= 300) {
        res.status(400).json({ error: 'COMMENT_LENGTH_INVALID' });
        return;
    }

    db.run(
        'INSERT INTO comments (user_id, post_id, content, parent_id) VALUES (?, ?, ?, ?)',
        [req.user.id, req.params.id, content, parentId],
        function insertComment(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.json({ id: this.lastID });
        }
    );
});

app.post('/forum/api/comments/:id/like', requireAuth, (req, res) => {
    const commentId = Number(req.params.id);
    db.get('SELECT id FROM comment_likes WHERE comment_id = ? AND user_id = ?', [commentId, req.user.id], (checkErr, row) => {
        if (checkErr) {
            res.status(500).json({ error: checkErr.message });
            return;
        }
        if (row) {
            db.run('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?', [commentId, req.user.id], (deleteErr) => {
                if (deleteErr) {
                    res.status(500).json({ error: deleteErr.message });
                    return;
                }
                refreshCommentLikes(commentId, (refreshErr, count) => {
                    if (refreshErr) {
                        res.status(500).json({ error: refreshErr.message });
                        return;
                    }
                    res.json({ liked: false, likes: count });
                });
            });
            return;
        }
        db.run('INSERT INTO comment_likes (comment_id, user_id) VALUES (?, ?)', [commentId, req.user.id], (insertErr) => {
            if (insertErr) {
                res.status(500).json({ error: insertErr.message });
                return;
            }
            refreshCommentLikes(commentId, (refreshErr, count) => {
                if (refreshErr) {
                    res.status(500).json({ error: refreshErr.message });
                    return;
                }
                res.json({ liked: true, likes: count });
            });
        });
    });
});

app.delete('/forum/api/comments/:id', requireAuth, (req, res) => {
    db.run(
        'DELETE FROM comments WHERE (id = ? OR parent_id = ?) AND user_id = ?',
        [req.params.id, req.params.id, req.user.id],
        function deleteComment(err) {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            if (!this.changes) {
                res.status(403).json({ error: 'NO_PERMISSION_OR_NOT_FOUND' });
                return;
            }
            res.json({ deleted: this.changes });
        }
    );
});

app.get('/forum/api/me/stats', requireAuth, (req, res) => {
    db.get(
        `SELECT
            (SELECT COUNT(*) FROM posts WHERE user_id = ?) AS posts_count,
            (SELECT COUNT(*) FROM comments WHERE user_id = ?) AS comments_count`,
        [req.user.id, req.user.id],
        (err, row) => {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.json({ posts: row?.posts_count || 0, comments: row?.comments_count || 0 });
        }
    );
});

app.get('/forum/api/me/posts', requireAuth, (req, res) => {
    db.all(
        `SELECT p.*, 
            (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM post_favorites pf WHERE pf.post_id = p.id) AS favorites,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.parent_id IS NULL) AS comments_count,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked,
            EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited
         FROM posts p
         WHERE p.user_id = ?
         ORDER BY p.created_at DESC`,
        [req.user.id, req.user.id, req.user.id],
        (err, rows = []) => {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.json({ posts: rows.map((row) => serializePost(row, { summary: false })) });
        }
    );
});

app.get('/forum/api/me/favorites', requireAuth, (req, res) => {
    db.all(
        `SELECT p.*,
            (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM post_favorites pf WHERE pf.post_id = p.id) AS favorites,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.parent_id IS NULL) AS comments_count,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked,
            EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited
         FROM post_favorites pf
         JOIN posts p ON p.id = pf.post_id
         WHERE pf.user_id = ?
         ORDER BY pf.created_at DESC`,
        [req.user.id, req.user.id, req.user.id],
        (err, rows = []) => {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.json({ posts: rows.map((row) => serializePost(row, { summary: false })) });
        }
    );
});

app.get('/forum/api/me/comments', requireAuth, (req, res) => {
    db.all(
        `SELECT c.id, c.post_id, c.content, c.created_at, p.title AS post_title
         FROM comments c
         LEFT JOIN posts p ON p.id = c.post_id
         WHERE c.user_id = ?
         ORDER BY c.created_at DESC`,
        [req.user.id],
        (err, rows = []) => {
            if (err) {
                res.status(500).json({ error: err.message });
                return;
            }
            res.json({ comments: rows });
        }
    );
});

app.use((req, res, next) => {
    if (FORUM_PAGE_MAP[req.path]) {
        res.sendFile(FORUM_PAGE_MAP[req.path], { root: PUBLIC_DIR });
        return;
    }

    if (req.path.startsWith('/forum/post/')) {
        res.sendFile('post.html', { root: PUBLIC_DIR });
        return;
    }

    next();
});

app.use('/forum', express.static(PUBLIC_DIR, { fallthrough: true, extensions: ['html'] }));
app.use(express.static(PUBLIC_DIR, { fallthrough: true }));

app.listen(port, () => {
    console.log(`Server listening at http://localhost:${port}`);
});
