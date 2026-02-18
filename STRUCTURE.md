# Forum Project Structure

## Root
- `server.js` — Express server, API routes, auth/session, forum business logic
- `package.json` / `package-lock.json` — Node dependencies and scripts
- `scripts/keepalive.sh` — keepalive helper script
- `public/` — static frontend pages and client-side JS/CSS
- `docs/forum-docs/` — product/API documentation snapshots
- `docs/design/` — UI/UX design playbooks and review templates

## Frontend (`public/`)
- `index.html` — forum home / post list entry
- `post.html` — post detail and comments
- `new.html` — create post
- `hot.html` — hot ranking page
- `login.html` / `register.html` — auth flow
- `me-posts.html` / `me-comments.html` / `me-favorites.html` — profile pages
- `app.js` — frontend interactions (likes, favorites, replies, etc.)
- `styles.css` — global styles

## Backend responsibilities (`server.js`)
- Auth (login/register/OTP/invite flow)
- Posts / comments CRUD
- Like + favorite toggles
- Personal center APIs
- Health check endpoints
- Role/permission checks (including delete visibility and server-side guard)

## Notes
- `node_modules/` intentionally excluded from repository.
- Runtime DB files (`forum.db`) intentionally excluded; create/migrate in deployment.
