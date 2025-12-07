import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// ES Module dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5001;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/aq-dashboard';
const DATA_DIR = path.join(__dirname, 'data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Middleware
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false
}));
app.use(express.json());

// Logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// MongoDB state
let mongoConnected = false;
let mongoose = null;
let DeviceConfig = null;

// Try to connect to MongoDB (optional)
async function tryConnectMongoDB() {
  try {
    mongoose = (await import('mongoose')).default;
    DeviceConfig = (await import('./models/DeviceConfig.js')).default;

    await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 5000, // Timeout after 5 seconds
    });

    mongoConnected = true;
    console.log('✅ Connected to MongoDB');

    mongoose.connection.on('error', (err) => {
      console.error('❌ MongoDB error:', err.message);
      mongoConnected = false;
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('⚠️  MongoDB disconnected');
      mongoConnected = false;
    });

  } catch (error) {
    mongoConnected = false;
    console.log('ℹ️  MongoDB not available, using file-based storage');
    console.log(`   (${error.message})`);
  }
}

// File-based storage functions
function getConfigFilePath(deviceUuid) {
  // Sanitize UUID for filename
  const safeUuid = deviceUuid.replace(/[^a-zA-Z0-9-]/g, '');
  return path.join(DATA_DIR, `config_${safeUuid}.json`);
}

function readConfigFromFile(deviceUuid) {
  const filePath = getConfigFilePath(deviceUuid);
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error reading config file:', error.message);
  }
  return null;
}

function writeConfigToFile(deviceUuid, config) {
  const filePath = getConfigFilePath(deviceUuid);
  try {
    fs.writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf-8');
    return true;
  } catch (error) {
    console.error('Error writing config file:', error.message);
    return false;
  }
}

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    mongoConnected,
    storageMode: mongoConnected ? 'mongodb' : 'file',
    timestamp: new Date().toISOString()
  });
});

// Get device configuration
app.get('/api/config/:deviceUuid', async (req, res) => {
  try {
    const { deviceUuid } = req.params;

    if (!deviceUuid || typeof deviceUuid !== 'string') {
      return res.status(400).json({ error: 'Invalid device UUID' });
    }

    let config = null;

    // Try MongoDB first
    if (mongoConnected && DeviceConfig) {
      try {
        config = await DeviceConfig.findOne({ deviceUuid });
      } catch (err) {
        console.error('MongoDB read error:', err.message);
      }
    }

    // Fallback to file-based storage
    if (!config) {
      config = readConfigFromFile(deviceUuid);
    }

    if (!config) {
      return res.status(404).json({ error: 'Configuration not found' });
    }

    res.json({
      features: config.features || []
    });
  } catch (error) {
    console.error('Error fetching config:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Save device configuration
app.post('/api/config/:deviceUuid', async (req, res) => {
  try {
    const { deviceUuid } = req.params;
    const { features } = req.body;

    if (!deviceUuid || typeof deviceUuid !== 'string') {
      return res.status(400).json({ error: 'Invalid device UUID' });
    }

    if (!Array.isArray(features)) {
      return res.status(400).json({ error: 'Features must be an array' });
    }

    // Validate features structure
    for (const feature of features) {
      if (!feature.type || !['led', 'relay'].includes(feature.type.toLowerCase())) {
        return res.status(400).json({ error: 'Invalid feature type. Must be "led" or "relay"' });
      }
      if (typeof feature.pin !== 'number' || feature.pin < 0 || feature.pin > 32) {
        return res.status(400).json({ error: 'Invalid pin number. Must be between 0 and 32' });
      }
    }

    const configData = {
      deviceUuid,
      features,
      updatedAt: new Date().toISOString()
    };

    let savedToMongo = false;
    let savedToFile = false;

    // Try MongoDB first
    if (mongoConnected && DeviceConfig) {
      try {
        await DeviceConfig.findOneAndUpdate(
          { deviceUuid },
          configData,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        savedToMongo = true;
      } catch (err) {
        console.error('MongoDB write error:', err.message);
      }
    }

    // Always save to file as backup
    savedToFile = writeConfigToFile(deviceUuid, configData);

    if (!savedToMongo && !savedToFile) {
      return res.status(500).json({ error: 'Failed to save configuration' });
    }

    res.json({
      success: true,
      message: `Configuration saved successfully (${savedToMongo ? 'MongoDB' : 'file'})`,
      features,
      storageMode: savedToMongo ? 'mongodb' : 'file'
    });
  } catch (error) {
    console.error('Error saving config:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Start server
async function startServer() {
  try {
    // Try to connect to MongoDB (non-blocking)
    await tryConnectMongoDB();

    // Start Express server (works with or without MongoDB)
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`📡 Health check: http://localhost:${PORT}/api/health`);
      console.log(`💾 Storage: ${mongoConnected ? 'MongoDB' : 'File-based'}`);
      if (!mongoConnected) {
        console.log(`📁 Data dir: ${DATA_DIR}`);
      }
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, closing server...');
  if (mongoose && mongoose.connection) {
    await mongoose.connection.close();
  }
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('SIGINT received, closing server...');
  if (mongoose && mongoose.connection) {
    await mongoose.connection.close();
  }
  process.exit(0);
});

// Start the server
startServer();