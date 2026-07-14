let currentSort = 'cpu';
let allServices = [];
let allProcesses = [];
let statsInterval = null;
let serviceEventListeners = new Map();
let processEventListeners = new Map();

document.addEventListener('DOMContentLoaded', () => {
  initializeEventListeners();
  loadInitialData();
  statsInterval = setInterval(updateSystemStats, 2000);
});

// Cleanup function to prevent memory leaks
window.addEventListener('beforeunload', () => {
  if (statsInterval) {
    clearInterval(statsInterval);
    statsInterval = null;
  }
  
  // Remove all event listeners
  serviceEventListeners.forEach((listener, checkbox) => {
    checkbox.removeEventListener('change', listener);
  });
  processEventListeners.forEach((listener, checkbox) => {
    checkbox.removeEventListener('change', listener);
  });
  
  serviceEventListeners.clear();
  processEventListeners.clear();
});

function initializeEventListeners() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
      e.target.classList.add('active');
      e.target.setAttribute('aria-selected', 'true');
      const tab = e.target.dataset.tab;
      document.getElementById(tab).classList.add('active');
      if (tab === 'services') loadServices();
      if (tab === 'processes') loadProcesses();
    });
  });

  document.querySelectorAll('.profile-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const profile = e.currentTarget.dataset.profile;
      applyProfile(profile);
    });
  });

  document.querySelectorAll('.sort-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      currentSort = e.target.dataset.sort;
      renderProcesses();
    });
  });

  document.getElementById('service-search').addEventListener('input', (e) => {
    renderServices(e.target.value);
  });

  document.getElementById('process-search').addEventListener('input', (e) => {
    renderProcesses(e.target.value);
  });
}

async function loadInitialData() {
  await loadServices();
  await loadProcesses();
}

async function loadServices() {
  try {
    const services = await window.api.getServices();
    allServices = services;
    renderServices();
  } catch (error) {
    console.error('Error loading services:', error);
    document.getElementById('services-list').innerHTML = '<div class="loading error">Failed to load services</div>';
  }
}

async function loadProcesses() {
  try {
    const processes = await window.api.getProcesses();
    allProcesses = processes;
    renderProcesses();
  } catch (error) {
    console.error('Error loading processes:', error);
    document.getElementById('processes-list').innerHTML = '<div class="loading error">Failed to load processes</div>';
  }
}

function renderServices(filter = '') {
  const list = document.getElementById('services-list');
  const filtered = allServices.filter(s =>
    s.name.toLowerCase().includes(filter.toLowerCase()) ||
    s.description.toLowerCase().includes(filter.toLowerCase())
  );

  if (filtered.length === 0) {
    list.innerHTML = '<div class="loading">No services found</div>';
    return;
  }

  // Clear the list first
  list.innerHTML = '';
  
  // Use DOM methods instead of innerHTML for better security and performance
  filtered.forEach(service => {
    const item = document.createElement('div');
    item.className = 'service-item';
    
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'checkbox service-toggle';
    checkbox.dataset.service = service.name;
    checkbox.checked = service.active;
    
    const itemInfo = document.createElement('div');
    itemInfo.className = 'item-info';
    
    const itemName = document.createElement('div');
    itemName.className = 'item-name';
    itemName.textContent = service.name;
    
    const itemDesc = document.createElement('div');
    itemDesc.className = 'item-desc';
    itemDesc.textContent = service.description;
    
    const statusBadge = document.createElement('span');
    statusBadge.className = `status-badge ${service.active ? 'active' : 'inactive'}`;
    statusBadge.textContent = service.active ? 'Active' : 'Inactive';
    
    itemInfo.appendChild(itemName);
    itemInfo.appendChild(itemDesc);
    item.appendChild(checkbox);
    item.appendChild(itemInfo);
    item.appendChild(statusBadge);
    list.appendChild(item);
  });

  // Remove old event listeners first to prevent memory leaks
  serviceEventListeners.forEach((listener, checkbox) => {
    checkbox.removeEventListener('change', listener);
  });
  serviceEventListeners.clear();
  
  document.querySelectorAll('.service-toggle').forEach(checkbox => {
    const listener = async (e) => {
      const serviceName = e.target.dataset.service;
      try {
        if (e.target.checked) {
          const result = await window.api.startService(serviceName);
          if (!result.success) {
            console.error('Failed to start service:', result.error);
            e.target.checked = false;
          }
        } else {
          const result = await window.api.stopService(serviceName);
          if (!result.success) {
            console.error('Failed to stop service:', result.error);
            e.target.checked = true;
          }
        }
      } catch (error) {
        console.error('Service operation failed:', error);
        e.target.checked = !e.target.checked;
      }
    };
    checkbox.addEventListener('change', listener);
    serviceEventListeners.set(checkbox, listener);
  });
}

function renderProcesses(filter = '') {
  const list = document.getElementById('processes-list');
  let filtered = allProcesses.filter(p =>
    p.name.toLowerCase().includes(filter.toLowerCase())
  );

  if (currentSort === 'cpu') {
    filtered.sort((a, b) => b.cpu - a.cpu);
  } else if (currentSort === 'memory') {
    filtered.sort((a, b) => b.memory - a.memory);
  } else {
    filtered.sort((a, b) => a.name.localeCompare(b.name));
  }

  if (filtered.length === 0) {
    list.innerHTML = '<div class="loading">No processes found</div>';
    return;
  }

  // Clear the list first
  list.innerHTML = '';
  
  // Use DOM methods instead of innerHTML for better security and performance
  filtered.forEach(process => {
    const item = document.createElement('div');
    item.className = 'process-item';
    
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'checkbox process-toggle';
    checkbox.dataset.pid = process.pid;
    
    const itemInfo = document.createElement('div');
    itemInfo.className = 'item-info';
    
    const itemName = document.createElement('div');
    itemName.className = 'item-name';
    itemName.textContent = process.name;
    
    const itemDesc = document.createElement('div');
    itemDesc.className = 'item-desc';
    itemDesc.textContent = `PID: ${process.pid}`;
    
    const itemStats = document.createElement('div');
    itemStats.className = 'item-stats';
    
    const cpuStat = document.createElement('div');
    cpuStat.textContent = `CPU: ${process.cpu.toFixed(1)}%`;
    
    const ramStat = document.createElement('div');
    ramStat.textContent = `RAM: ${process.memory.toFixed(0)}MB`;
    
    const statusBadge = document.createElement('span');
    statusBadge.className = 'status-badge running';
    statusBadge.textContent = 'Running';
    
    itemStats.appendChild(cpuStat);
    itemStats.appendChild(ramStat);
    itemInfo.appendChild(itemName);
    itemInfo.appendChild(itemDesc);
    item.appendChild(checkbox);
    item.appendChild(itemInfo);
    item.appendChild(itemStats);
    item.appendChild(statusBadge);
    list.appendChild(item);
  });

  // Remove old event listeners first to prevent memory leaks
  processEventListeners.forEach((listener, checkbox) => {
    checkbox.removeEventListener('change', listener);
  });
  processEventListeners.clear();
  
  document.querySelectorAll('.process-toggle').forEach(checkbox => {
    const listener = async (e) => {
      const pid = e.target.dataset.pid;
      try {
        if (e.target.checked) {
          const result = await window.api.killProcess(pid);
          if (result.success) {
            e.target.closest('.process-item').style.opacity = '0.5';
          } else {
            console.error('Failed to kill process:', result.error);
            e.target.checked = false;
          }
        }
      } catch (error) {
        console.error('Process operation failed:', error);
        e.target.checked = false;
      }
    };
    checkbox.addEventListener('change', listener);
    processEventListeners.set(checkbox, listener);
  });
}

async function updateSystemStats() {
  try {
    const stats = await window.api.getSystemStats();
    
    document.querySelector('.cpu-bar').style.width = stats.cpu + '%';
    document.querySelector('.cpu-value').textContent = stats.cpu.toFixed(0) + '%';

    document.querySelector('.ram-bar').style.width = stats.ram + '%';
    document.querySelector('.ram-value').textContent = stats.ram.toFixed(0) + '%';

    document.querySelector('.gpu-bar').style.width = stats.gpu + '%';
    document.querySelector('.gpu-value').textContent = stats.gpu.toFixed(0) + '%';

    document.querySelector('.power-value').textContent = stats.power.toFixed(1) + 'W';
  } catch (error) {
    console.error('Error updating system stats:', error);
  }
}

async function applyProfile(profile) {
  const profiles = {
    balanced: {
      services: [],
      processes: []
    },
    performance: {
      services: ['bluetooth', 'cups', 'avahi-daemon'],
      processes: ['firefox', 'chromium', 'evolution']
    },
    'power-saver': {
      services: ['bluetooth', 'cups', 'avahi-daemon', 'mysql', 'postgresql'],
      processes: ['firefox', 'chromium', 'spotify', 'docker']
    },
    custom: {
      services: [],
      processes: []
    }
  };

  const selectedProfile = profiles[profile];
  await window.api.applyProfile(selectedProfile);
  await loadServices();
  await loadProcesses();
}
