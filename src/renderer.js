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
  
  // Remove all event listeners safely
  serviceEventListeners.forEach((listener, checkbox) => {
    if (checkbox && typeof checkbox.removeEventListener === 'function') {
      checkbox.removeEventListener('change', listener);
    }
  });
  processEventListeners.forEach((listener, checkbox) => {
    if (checkbox && typeof checkbox.removeEventListener === 'function') {
      checkbox.removeEventListener('change', listener);
    }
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

function showLoading(elementId, message = 'Loading...') {
  const element = document.getElementById(elementId);
  if (element) {
    element.innerHTML = `<div class="loading">${message}</div>`;
  }
}

function showError(elementId, message) {
  const element = document.getElementById(elementId);
  if (element) {
    element.innerHTML = `<div class="loading error">${message}</div>`;
  }
}

function showUserError(message) {
  const errorElement = document.getElementById('user-error') || createErrorElement();
  errorElement.textContent = message;
  errorElement.style.display = 'block';
  
  // Hide after 5 seconds
  setTimeout(() => {
    errorElement.style.display = 'none';
  }, 5000);
}

function createErrorElement() {
  const errorElement = document.createElement('div');
  errorElement.id = 'user-error';
  errorElement.className = 'user-error';
  errorElement.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: #ff4444;
    color: white;
    padding: 10px 15px;
    border-radius: 4px;
    box-shadow: 0 2px 10px rgba(0,0,0,0.2);
    z-index: 1000;
    display: none;
  `;
  document.body.appendChild(errorElement);
  return errorElement;
}

async function loadServices() {
  try {
    showLoading('services-list', 'Loading services...');
    const result = await window.api.getServices();
    
    if (result.success === false) {
      showError('services-list', `Failed to load services: ${result.error || 'Unknown error'}`);
      return;
    }
    
    // Handle both old array format and new object format
    allServices = result.services || result;
    renderServices();
  } catch (error) {
    console.error('Error loading services:', error);
    showError('services-list', `Failed to load services: ${error.message}`);
  }
}

async function loadProcesses() {
  try {
    showLoading('processes-list', 'Loading processes...');
    const result = await window.api.getProcesses();
    
    if (result.success === false) {
      showError('processes-list', `Failed to load processes: ${result.error || 'Unknown error'}`);
      return;
    }
    
    // Handle both old array format and new object format
    allProcesses = result.processes || result;
    renderProcesses();
  } catch (error) {
    console.error('Error loading processes:', error);
    showError('processes-list', `Failed to load processes: ${error.message}`);
  }
}

function renderServices(filter = '') {
  const list = document.getElementById('services-list');
  
  if (!list) {
    console.error('Services list element not found');
    return;
  }
  
  if (!Array.isArray(allServices)) {
    list.innerHTML = '<div class="loading error">No service data available</div>';
    return;
  }
  
  const filtered = allServices.filter(s =>
    s && s.name && s.description &&
    (s.name.toLowerCase().includes(filter.toLowerCase()) ||
     s.description.toLowerCase().includes(filter.toLowerCase()))
  );

  if (filtered.length === 0) {
    list.innerHTML = '<div class="loading">No services found</div>';
    return;
  }

  // Clear the list first
  list.innerHTML = '';
  
  // Use DOM methods instead of innerHTML for better security and performance
  filtered.forEach(service => {
    try {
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
    } catch (error) {
      console.error('Failed to render service:', service, error);
    }
  });

  // Remove old event listeners first to prevent memory leaks
  serviceEventListeners.forEach((listener, checkbox) => {
    checkbox.removeEventListener('change', listener);
  });
  serviceEventListeners.clear();
  
  document.querySelectorAll('.service-toggle').forEach(checkbox => {
    const listener = async (e) => {
      const serviceName = e.target.dataset.service;
      const originalChecked = e.target.checked;
      
      // Disable checkbox during operation
      e.target.disabled = true;
      
      try {
        if (e.target.checked) {
          const result = await window.api.startService(serviceName);
          if (!result.success) {
            console.error('Failed to start service:', result.error);
            showUserError(`Failed to start ${serviceName}: ${result.error || 'Unknown error'}`);
            e.target.checked = false;
          }
        } else {
          const result = await window.api.stopService(serviceName);
          if (!result.success) {
            console.error('Failed to stop service:', result.error);
            showUserError(`Failed to stop ${serviceName}: ${result.error || 'Unknown error'}`);
            e.target.checked = true;
          }
        }
      } catch (error) {
        console.error('Service operation failed:', error);
        showUserError(`Service operation failed: ${error.message}`);
        e.target.checked = originalChecked;
      } finally {
        // Re-enable checkbox
        e.target.disabled = false;
      }
    };
    checkbox.addEventListener('change', listener);
    serviceEventListeners.set(checkbox, listener);
  });
}

function renderProcesses(filter = '') {
  const list = document.getElementById('processes-list');
  
  if (!list) {
    console.error('Processes list element not found');
    return;
  }
  
  if (!Array.isArray(allProcesses)) {
    list.innerHTML = '<div class="loading error">No process data available</div>';
    return;
  }
  
  let filtered = allProcesses.filter(p =>
    p && p.name && p.name.toLowerCase().includes(filter.toLowerCase())
  );

  if (currentSort === 'cpu') {
    filtered.sort((a, b) => (b.cpu || 0) - (a.cpu || 0));
  } else if (currentSort === 'memory') {
    filtered.sort((a, b) => (b.memory || 0) - (a.memory || 0));
  } else {
    filtered.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  if (filtered.length === 0) {
    list.innerHTML = '<div class="loading">No processes found</div>';
    return;
  }

  // Clear the list first
  list.innerHTML = '';
  
  // Use DOM methods instead of innerHTML for better security and performance
  filtered.forEach(process => {
    try {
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
      itemName.textContent = process.name || 'Unknown';
      
      const itemDesc = document.createElement('div');
      itemDesc.className = 'item-desc';
      itemDesc.textContent = `PID: ${process.pid || 'N/A'}`;
      
      const itemStats = document.createElement('div');
      itemStats.className = 'item-stats';
      
      const cpuStat = document.createElement('div');
      cpuStat.textContent = `CPU: ${(process.cpu || 0).toFixed(1)}%`;
      
      const ramStat = document.createElement('div');
      ramStat.textContent = `RAM: ${(process.memory || 0).toFixed(0)}MB`;
      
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
    } catch (error) {
      console.error('Failed to render process:', process, error);
    }
  });

  // Remove old event listeners first to prevent memory leaks
  processEventListeners.forEach((listener, checkbox) => {
    checkbox.removeEventListener('change', listener);
  });
  processEventListeners.clear();
  
  document.querySelectorAll('.process-toggle').forEach(checkbox => {
    const listener = async (e) => {
      const pid = e.target.dataset.pid;
      
      // Disable checkbox during operation
      e.target.disabled = true;
      
      try {
        if (e.target.checked) {
          const result = await window.api.killProcess(pid);
          if (result.success) {
            e.target.closest('.process-item').style.opacity = '0.5';
            showUserError(`Process ${pid} killed successfully`);
          } else {
            console.error('Failed to kill process:', result.error);
            showUserError(`Failed to kill process ${pid}: ${result.error || 'Unknown error'}`);
            e.target.checked = false;
          }
        }
      } catch (error) {
        console.error('Process operation failed:', error);
        showUserError(`Process operation failed: ${error.message}`);
        e.target.checked = false;
      } finally {
        // Re-enable checkbox
        e.target.disabled = false;
      }
    };
    checkbox.addEventListener('change', listener);
    processEventListeners.set(checkbox, listener);
  });
}

async function updateSystemStats() {
  try {
    const result = await window.api.getSystemStats();
    
    // Handle both old and new response formats
    const stats = result.success !== undefined ? result : { success: true, ...result };
    
    if (!stats.success) {
      console.error('Stats error:', stats.error);
      return;
    }
    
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

  if (!profiles[profile]) {
    showUserError(`Unknown profile: ${profile}`);
    return;
  }

  const selectedProfile = profiles[profile];
  
  // Show loading state
  const profileBtn = document.querySelector(`.profile-btn[data-profile="${profile}"]`);
  if (profileBtn) {
    profileBtn.disabled = true;
    profileBtn.textContent = 'Applying...';
  }
  
  try {
    const result = await window.api.applyProfile(selectedProfile);
    
    if (result.success) {
      showUserError(`Profile "${profile}" applied successfully`);
      await loadServices();
      await loadProcesses();
    } else {
      showUserError(`Failed to apply profile: ${result.error || 'Unknown error'}`);
      console.error('Profile application failed:', result);
    }
  } catch (error) {
    showUserError(`Profile application error: ${error.message}`);
    console.error('Profile application error:', error);
  } finally {
    // Restore button state
    if (profileBtn) {
      profileBtn.disabled = false;
      profileBtn.textContent = profile.charAt(0).toUpperCase() + profile.slice(1);
    }
  }
}
