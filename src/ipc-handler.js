import { ipcMain } from 'electron';
import { execSync, exec } from 'child_process';
import { promisify } from 'util';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';

const execAsync = promisify(exec);

// Command timeout (5 seconds)
const COMMAND_TIMEOUT = 5000;

// Whitelist of allowed service names for security
const ALLOWED_SERVICE_NAMES = new Set([
  'bluetooth',
  'cups',
  'avahi-daemon',
  'mysql',
  'postgresql',
  'docker',
  'NetworkManager',
  'ModemManager',
  'irqbalance'
]);

// Helper function to execute commands with timeout
async function execWithTimeout(command, timeout = COMMAND_TIMEOUT) {
  const controller = new AbortController();
  const { signal } = controller;
  
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeout);
  
  try {
    const result = await execAsync(command, { signal });
    clearTimeout(timeoutId);
    return result;
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
}

// Validate service name against whitelist
function isValidServiceName(name) {
  if (!name || typeof name !== 'string') return false;
  const baseName = name.replace('.service', '');
  return ALLOWED_SERVICE_NAMES.has(baseName);
}

// Validate process name (basic validation)
function isValidProcessName(name) {
  if (!name || typeof name !== 'string') return false;
  // Only allow alphanumeric, hyphens, underscores, and dots
  return /^[a-zA-Z0-9_.-]+$/.test(name);
}

// Find available power supply
function findPowerSupply() {
  try {
    const powerSupplyDir = '/sys/class/power_supply';
    const devices = readdirSync(powerSupplyDir);
    
    // Look for battery devices first
    const battery = devices.find(d => d.startsWith('BAT'));
    if (battery) return path.join(powerSupplyDir, battery, 'power_now');
    
    // Fallback to any device
    if (devices.length > 0) {
      return path.join(powerSupplyDir, devices[0], 'power_now');
    }
    
    return null;
  } catch (error) {
    return null;
  }
}

// IPC handler for getting system services
ipcMain.handle('getServices', async () => {
  try {
    const { stdout } = await execWithTimeout('systemctl list-units --type=service --all --no-pager --output=json');
    const services = JSON.parse(stdout);

    const commonServices = [
      'bluetooth.service',
      'cups.service',
      'avahi-daemon.service',
      'mysql.service',
      'postgresql.service',
      'docker.service',
      'NetworkManager.service',
      'ModemManager.service',
      'irqbalance.service'
    ];

    return commonServices.map(name => {
      const service = services.find(s => s.unit === name);
      return {
        name: name.replace('.service', ''),
        description: service?.description || name,
        active: service?.active === 'active' && service?.sub === 'running'
      };
    }).filter(s => s);
  } catch (error) {
    console.error('Error getting services:', error);
    return { success: false, error: error.message, services: [] };
  }
});

// IPC handler for getting running processes
ipcMain.handle('getProcesses', async () => {
  try {
    const { stdout } = await execWithTimeout('ps aux --no-headers');
    const lines = stdout.trim().split('\n');

    const processes = lines.map(line => {
      try {
        const parts = line.split(/\s+/);
        // Validate we have enough parts
        if (parts.length < 11) return null;
        
        const pid = parseInt(parts[1]);
        const cpu = parseFloat(parts[2]);
        const memory = parseFloat(parts[5]) / 1024;
        const name = parts.slice(10).join(' ') || parts[10];
        
        // Validate parsed values
        if (isNaN(pid) || isNaN(cpu) || isNaN(memory)) return null;
        
        return {
          pid: pid,
          cpu: cpu,
          memory: memory,
          name: name
        };
      } catch (parseError) {
        console.warn('Failed to parse process line:', line, parseError);
        return null;
      }
    }).filter(p => p && (p.cpu > 0.1 || p.memory > 10));

    return { success: true, processes: processes.slice(0, 50) };
  } catch (error) {
    console.error('Error getting processes:', error);
    return { success: false, error: error.message, processes: [] };
  }
});

// IPC handler for system stats
ipcMain.handle('getSystemStats', async () => {
  try {
    let cpu = 0;
    let ram = 0;
    let gpu = 0;
    let power = 0;

    try {
      const { stdout: cpuOut } = await execWithTimeout("top -bn1 | grep 'Cpu(s)' | awk '{print $2}' | cut -d'%' -f1");
      cpu = parseFloat(cpuOut.trim()) || 0;
    } catch (e) {
      console.warn('CPU stats failed:', e.message);
      cpu = 0;
    }

    try {
      const { stdout: memOut } = await execWithTimeout("free | grep Mem | awk '{print ($3/$2) * 100}'");
      ram = parseFloat(memOut.trim()) || 0;
    } catch (e) {
      console.warn('RAM stats failed:', e.message);
      ram = 0;
    }

    try {
      const { stdout: gpuOut } = await execWithTimeout("nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits 2>/dev/null || echo '0'");
      gpu = parseFloat(gpuOut.trim()) || 0;
    } catch (e) {
      console.warn('GPU stats failed:', e.message);
      gpu = 0;
    }

    try {
      const powerSupplyPath = findPowerSupply();
      if (powerSupplyPath) {
        const { stdout: powerOut } = await execWithTimeout(`cat ${powerSupplyPath} 2>/dev/null | awk '{print $1/1000000}' || echo '0'`);
        power = parseFloat(powerOut.trim()) || 0;
      }
    } catch (e) {
      console.warn('Power stats failed:', e.message);
      power = 0;
    }

    return {
      success: true,
      cpu: Math.min(100, Math.max(0, cpu)),
      ram: Math.min(100, Math.max(0, ram)),
      gpu: Math.min(100, Math.max(0, gpu)),
      power: Math.max(0, power)
    };
  } catch (error) {
    console.error('Error getting system stats:', error);
    return { success: false, error: error.message, cpu: 0, ram: 0, gpu: 0, power: 0 };
  }
});

// IPC handler for stopping a service
ipcMain.handle('stopService', async (event, serviceName) => {
  try {
    if (!serviceName || typeof serviceName !== 'string') {
      return { success: false, error: 'Invalid service name' };
    }
    
    // Validate against whitelist to prevent command injection
    if (!isValidServiceName(serviceName)) {
      return { success: false, error: 'Service not allowed or invalid format' };
    }
    
    // Use the base name without .service suffix for consistency
    const baseName = serviceName.replace('.service', '');
    
    await execWithTimeout(`pkexec systemctl stop ${baseName}.service`);
    return { success: true };
  } catch (error) {
    console.error(`Error stopping service ${serviceName}:`, error);
    return { success: false, error: error.message };
  }
});

// IPC handler for starting a service
ipcMain.handle('startService', async (event, serviceName) => {
  try {
    if (!serviceName || typeof serviceName !== 'string') {
      return { success: false, error: 'Invalid service name' };
    }
    
    // Validate against whitelist to prevent command injection
    if (!isValidServiceName(serviceName)) {
      return { success: false, error: 'Service not allowed or invalid format' };
    }
    
    // Use the base name without .service suffix for consistency
    const baseName = serviceName.replace('.service', '');
    
    await execWithTimeout(`pkexec systemctl start ${baseName}.service`);
    return { success: true };
  } catch (error) {
    console.error(`Error starting service ${serviceName}:`, error);
    return { success: false, error: error.message };
  }
});

// IPC handler for killing a process
ipcMain.handle('killProcess', async (event, pid) => {
  try {
    const pidNum = parseInt(pid);
    if (isNaN(pidNum) || pidNum <= 0) {
      return { success: false, error: 'Invalid PID' };
    }
    
    // Don't allow killing critical system processes
    if (pidNum === 1 || pidNum === process.pid) {
      return { success: false, error: 'Cannot kill critical process' };
    }
    
    // Check if process exists first
    try {
      process.kill(pidNum, 0); // Signal 0 checks if process exists
    } catch (err) {
      return { success: false, error: 'Process not found or already terminated' };
    }
    
    process.kill(pidNum, 'SIGTERM');
    return { success: true };
  } catch (error) {
    console.error(`Error killing process ${pid}:`, error);
    return { success: false, error: error.message };
  }
});

// Validate profile object structure
function validateProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    return { valid: false, error: 'Profile must be an object' };
  }
  
  if (!Array.isArray(profile.services)) {
    return { valid: false, error: 'Profile.services must be an array' };
  }
  
  if (!Array.isArray(profile.processes)) {
    return { valid: false, error: 'Profile.processes must be an array' };
  }
  
  // Validate each service name
  for (const service of profile.services) {
    if (!isValidServiceName(service)) {
      return { valid: false, error: `Invalid service name: ${service}` };
    }
  }
  
  // Validate each process name
  for (const processName of profile.processes) {
    if (!isValidProcessName(processName)) {
      return { valid: false, error: `Invalid process name: ${processName}` };
    }
  }
  
  return { valid: true };
}

// IPC handler for applying profiles
ipcMain.handle('applyProfile', async (event, profile) => {
  try {
    // Validate profile structure
    const validation = validateProfile(profile);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }
    
    const results = {
      services: [],
      processes: []
    };
    
    // Stop services
    for (const service of profile.services) {
      try {
        const baseName = service.replace('.service', '');
        await execWithTimeout(`pkexec systemctl stop ${baseName}.service 2>/dev/null || true`);
        results.services.push({ service: baseName, success: true });
      } catch (error) {
        console.error(`Failed to stop service ${service}:`, error);
        results.services.push({ service: service, success: false, error: error.message });
      }
    }
    
    // Kill processes
    for (const processName of profile.processes) {
      try {
        await execWithTimeout(`pkill -f ${processName} 2>/dev/null || true`);
        results.processes.push({ process: processName, success: true });
      } catch (error) {
        console.error(`Failed to kill process ${processName}:`, error);
        results.processes.push({ process: processName, success: false, error: error.message });
      }
    }
    
    return { success: true, results };
  } catch (error) {
    console.error('Error applying profile:', error);
    return { success: false, error: error.message };
  }
});
