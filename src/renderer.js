let currentSort = 'cpu';
let allServices = [];
let allProcesses = [];

document.addEventListener('DOMContentLoaded', () => {
  initializeEventListeners();
  loadInitialData();
  setInterval(updateSystemStats, 2000);
});

function initializeEventListeners() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
      e.target.classList.add('active');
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
  const services = await window.api.getServices();
  allServices = services;
  renderServices();
}

async function loadProcesses() {
  const processes = await window.api.getProcesses();
  allProcesses = processes;
  renderProcesses();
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

  list.innerHTML = filtered.map(service => `
    <div class="service-item">
      <input type="checkbox" class="checkbox service-toggle" data-service="${service.name}"
        ${service.active ? 'checked' : ''}>
      <div class="item-info">
        <div class="item-name">${service.name}</div>
        <div class="item-desc">${service.description}</div>
      </div>
      <span class="status-badge ${service.active ? 'active' : 'inactive'}">
        ${service.active ? 'Active' : 'Inactive'}
      </span>
    </div>
  `).join('');

  document.querySelectorAll('.service-toggle').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      const serviceName = e.target.dataset.service;
      if (e.target.checked) {
        window.api.startService(serviceName);
      } else {
        window.api.stopService(serviceName);
      }
    });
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

  list.innerHTML = filtered.map(process => `
    <div class="process-item">
      <input type="checkbox" class="checkbox process-toggle" data-pid="${process.pid}">
      <div class="item-info">
        <div class="item-name">${process.name}</div>
        <div class="item-desc">PID: ${process.pid}</div>
      </div>
      <div class="item-stats">
        <div>CPU: ${process.cpu.toFixed(1)}%</div>
        <div>RAM: ${process.memory.toFixed(0)}MB</div>
      </div>
      <span class="status-badge running">Running</span>
    </div>
  `).join('');

  document.querySelectorAll('.process-toggle').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      const pid = e.target.dataset.pid;
      if (e.target.checked) {
        window.api.killProcess(pid);
        e.target.closest('.process-item').style.opacity = '0.5';
      }
    });
  });
}

async function updateSystemStats() {
  const stats = await window.api.getSystemStats();

  document.querySelector('.cpu-bar').style.width = stats.cpu + '%';
  document.querySelector('.cpu-value').textContent = stats.cpu.toFixed(0) + '%';

  document.querySelector('.ram-bar').style.width = stats.ram + '%';
  document.querySelector('.ram-value').textContent = stats.ram.toFixed(0) + '%';

  document.querySelector('.gpu-bar').style.width = stats.gpu + '%';
  document.querySelector('.gpu-value').textContent = stats.gpu.toFixed(0) + '%';

  document.querySelector('.power-value').textContent = stats.power.toFixed(1) + 'W';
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
