import { ipcMain } from 'electron';
import { execSync, exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

// IPC handler for getting system services
ipcMain.handle('getServices', async () => {
  try {
    const { stdout } = await execAsync('systemctl list-units --type=service --all --no-pager --output=json');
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
    return [];
  }
});

// IPC handler for getting running processes
ipcMain.handle('getProcesses', async () => {
  try {
    const { stdout } = await execAsync('ps aux --no-headers');
    const lines = stdout.trim().split('\n');

    const processes = lines.map(line => {
      const parts = line.split(/\s+/);
      return {
        pid: parseInt(parts[1]),
        cpu: parseFloat(parts[2]),
        memory: parseFloat(parts[5]) / 1024,
        name: parts.slice(10).join(' ') || parts[10]
      };
    }).filter(p => p.cpu > 0.1 || p.memory > 10);

    return processes.slice(0, 50);
  } catch (error) {
    console.error('Error getting processes:', error);
    return [];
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
      const { stdout: cpuOut } = await execAsync("top -bn1 | grep 'Cpu(s)' | awk '{print $2}' | cut -d'%' -f1");
      cpu = parseFloat(cpuOut.trim()) || 0;
    } catch (e) {
      cpu = 0;
    }

    try {
      const { stdout: memOut } = await execAsync("free | grep Mem | awk '{print ($3/$2) * 100}'");
      ram = parseFloat(memOut.trim()) || 0;
    } catch (e) {
      ram = 0;
    }

    try {
      const { stdout: gpuOut } = await execAsync("nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits 2>/dev/null || echo '0'");
      gpu = parseFloat(gpuOut.trim()) || 0;
    } catch (e) {
      gpu = 0;
    }

    try {
      const { stdout: powerOut } = await execAsync("cat /sys/class/power_supply/BAT0/power_now 2>/dev/null | awk '{print $1/1000000}' || echo '0'");
      power = parseFloat(powerOut.trim()) || 0;
    } catch (e) {
      power = 0;
    }

    return {
      cpu: Math.min(100, Math.max(0, cpu)),
      ram: Math.min(100, Math.max(0, ram)),
      gpu: Math.min(100, Math.max(0, gpu)),
      power: Math.max(0, power)
    };
  } catch (error) {
    console.error('Error getting system stats:', error);
    return { cpu: 0, ram: 0, gpu: 0, power: 0 };
  }
});

// IPC handler for stopping a service
ipcMain.handle('stopService', async (event, serviceName) => {
  try {
    if (!serviceName || typeof serviceName !== 'string') {
      return { success: false, error: 'Invalid service name' };
    }
    
    // Basic validation to prevent command injection
    if (!/^[a-zA-Z0-9_.@-]+$/.test(serviceName)) {
      return { success: false, error: 'Invalid service name format' };
    }
    
    await execAsync(`pkexec systemctl stop ${serviceName}.service`);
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
    
    // Basic validation to prevent command injection
    if (!/^[a-zA-Z0-9_.@-]+$/.test(serviceName)) {
      return { success: false, error: 'Invalid service name format' };
    }
    
    await execAsync(`pkexec systemctl start ${serviceName}.service`);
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
    
    process.kill(pidNum, 'SIGTERM');
    return { success: true };
  } catch (error) {
    console.error(`Error killing process ${pid}:`, error);
    return { success: false, error: error.message };
  }
});

// IPC handler for applying profiles
ipcMain.handle('applyProfile', async (event, profile) => {
  try {
    for (const service of profile.services) {
      await execAsync(`pkexec systemctl stop ${service}.service 2>/dev/null || true`);
    }
    for (const processName of profile.processes) {
      await execAsync(`pkill -f ${processName} 2>/dev/null || true`);
    }
    return { success: true };
  } catch (error) {
    console.error('Error applying profile:', error);
    return { success: false, error: error.message };
  }
});
