# AQ Dashboard Backend

Simple Node.js/Express API for storing device configurations.

## Deploy to Render.com

1. Push this folder to a GitHub repository
2. Go to [render.com](https://render.com) and sign up
3. Click "New" → "Web Service"
4. Connect your GitHub repo (this backend folder)
5. Configure:
   - **Name**: aq-dashboard-backend
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free

6. Click "Create Web Service"

## Environment Variables (optional)

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | 5001 (Render sets this automatically) |
| `MONGODB_URI` | MongoDB connection string | Uses file-based storage if not set |

## API Endpoints

- `GET /api/health` - Server health check
- `GET /api/config/:deviceUuid` - Get device configuration
- `POST /api/config/:deviceUuid` - Save device configuration

## Storage

Backend supports two storage modes:
1. **MongoDB** - If `MONGODB_URI` is set
2. **File-based** - Fallback, stores JSON files in `/data` folder

For Render free tier, file-based storage works but files are ephemeral (lost on restart). For persistent storage, use MongoDB Atlas free tier.
