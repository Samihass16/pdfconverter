# PDF Converter – Free Online PDF Tools

Hybrid browser + worker PDF processing platform with **React + Vite + Tailwind CSS** in `frontend/` and **Node.js + Express + BullMQ + Cloudflare R2** in `backend/`.

## Project Structure

```
├── frontend/
│   ├── src/
│   ├── public/
│   ├── index.html
│   ├── package.json
│   ├── vercel.json
│   └── vite.config.js
│
├── backend/
│   ├── src/
│   ├── tests/
│   ├── package.json
│   └── Dockerfile
│
├── docker-compose.yml
├── render.yaml
├── .env.example
└── README.md
```

## Local Development

### 1. Backend API
```bash
cd backend
npm install
npm start
```
Optional worker (when `REDIS_URL` is configured):
```bash
cd backend
npm run worker
```
Run backend tests:
```bash
cd backend
npm test
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

### Local Docker Compose (API + Worker + Redis)
```bash
cp .env.example .env
docker compose up --build
```

## Production Deployment

### 1. Storage & Queue
- **Cloudflare R2**: Create a private bucket with a 1-day lifecycle cleanup rule and CORS allowing `PUT`/`GET` from your Vercel domain. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME`.
- **Redis**: Provision managed Redis and set `REDIS_URL`.

### 2. Backend API & Worker (Render)
- Deploy using [render.yaml](render.yaml) (`rootDir: backend`, `Dockerfile`).
- Web Service runs `node src/server.js`; Background Worker runs `node src/workers/worker.js`.
- Set `FRONTEND_URL` to your Vercel production URL.

### 3. Frontend (Vercel)
- Set **Root Directory** to `frontend`.
- Set environment variables:
  - `VITE_API_BASE_URL=https://your-render-api.onrender.com`
  - `VITE_AD_CLIENT_ID=ca-pub-...` (after AdSense approval)
  - `VITE_AD_SLOT_ID=...`
