# 🔐 Superuser Mode - Single Authentication

## Reduce Authentication Prompts

This document explains how to run the Performance Mode Manager with reduced authentication prompts by running as superuser.

---

## 🎯 Problem

When using the application in normal mode, each system modification (stopping services, changing CPU governor, etc.) requires separate `pkexec` authentication, which can be annoying when making multiple changes.

## ✅ Solutions

### Option 1: Run as Superuser (Recommended for Advanced Users)

**Launch the application with sudo:**

```bash
# For GUI
npm run start:gui-sudo

# For TUI  
npm run start:tui-sudo

# Direct commands
sudo electron branches/gui/main.js
sudo node branches/tui/tui-app.js
```

**What happens:**
- Application runs with root privileges
- No `pkexec` prompts for any operations
- Single authentication at startup
- Full system access

### Option 2: Authentication Caching (Implemented)

The application now includes **automatic authentication caching** that:

1. **Detects root privileges** automatically
2. **Caches successful authentications** for 5 minutes
3. **Reduces pkexec calls** for repeated operations
4. **Works transparently** - no configuration needed

**How it works:**
- First operation: `pkexec` prompt (normal)
- Subsequent operations on same service: Uses cached auth (no prompt)
- Cache expires after 5 minutes for security

### Option 3: Polkit Rule (Advanced - Persistent Solution)

Create a Polkit rule to allow password-less authentication for specific commands:

```bash
sudo nano /etc/polkit-1/rules.d/50-performance-manager.rules
```

Add this content:
```javascript
// Allow performance-mode-manager to manage services without password
polkit.addRule(function(action, subject) {
  if (action.id == "org.freedesktop.systemd1.manage-units" &&
      subject.user == "yourusername") {
    return polkit.Result.YES;
  }
});
```

**Note:** Replace `yourusername` with your actual username.

---

## 🛡️ Security Considerations

### Running as Superuser

**✅ Benefits:**
- Single authentication
- No repeated prompts
- Full system access

**⚠️ Risks:**
- Application has full root privileges
- Any bugs could affect system stability
- Only recommended for advanced users

### Authentication Caching

**✅ Benefits:**
- Reduces prompts without running as root
- Automatic 5-minute expiration
- Transparent to user

**✅ Security:**
- Cache automatically clears
- No persistent root access
- Safe for normal use

### Polkit Rules

**✅ Benefits:**
- Permanent solution
- No password prompts
- Fine-grained control

**⚠️ Risks:**
- Requires system configuration
- Applies to all applications
- Be careful with rule syntax

---

## 📋 Implementation Details

### Authentication Cache

> **Correction (2026-07-15):** this section originally described an `authCache` /
> `checkAuthCache()` / `addToAuthCache()` optimization. That code no longer exists
> anywhere in `branches/` — it did not survive the 2026-07-14 backend split into
> `branches/shared/{monitoring,tuning,diagnosis}/` (see [ARCHITECTURE.md](ARCHITECTURE.md)).
> Current behavior: **every** privileged call goes through `pkexec` unconditionally
> (`TuningService.runPrivilegedFile()` in `branches/shared/tuning/tuning-service.js`), so
> non-root users get a password prompt on every profile/service/sysctl change, not just
> the first one in a 5-minute window. If you're an agent about to "add" auth caching,
> check with the user first — it's unclear whether this was dropped deliberately (e.g. to
> avoid caching auth across unrelated privileged actions) or lost during the refactor.

**Code Location:** `branches/shared/tuning/tuning-service.js`

**Current logic (`runPrivilegedFile`):**
```javascript
if (this.isRoot) {
  return execFileAsync(command, args, options); // no pkexec needed
}
return execFileAsync('/usr/bin/pkexec', [command, ...args], options); // always prompts
```

---

## 🚀 Usage Recommendations

### For Most Users

**Use authentication caching (default):**
```bash
npm start  # GUI
npm run start:tui  # TUI
```

- First operation: Enter password
- Subsequent operations: No password needed (5 minutes)
- Safe and secure

### For Advanced Users

**Run as superuser for single authentication:**
```bash
npm run start:gui-sudo  # GUI
npm run start:tui-sudo  # TUI
```

- Enter password once at startup
- No further prompts
- Full system access

### For System Administrators

**Set up Polkit rules for password-less operation:**
```bash
sudo nano /etc/polkit-1/rules.d/50-performance-manager.rules
```

- Permanent solution
- No password prompts
- Requires careful configuration

---

## ⚠️ Important Notes

### 1. Security First

Always consider the security implications of running applications with elevated privileges. The authentication caching provides a good balance between convenience and security.

### 2. Cache Duration

The 5-minute cache duration is a reasonable balance:
- Long enough for multiple operations
- Short enough for security
- Configurable in code (`authCacheDuration`)

### 3. Root Detection

The application automatically detects if it's running as root and skips `pkexec` calls entirely, providing the best user experience.

### 4. Error Handling

All methods include proper error handling. If an operation fails, the cache is not updated, ensuring failed operations will prompt for authentication again.

---

## 📊 Comparison Table

| Method | Authentication Prompts | Security | Complexity |
|--------|----------------------|----------|------------|
| **Normal Mode** | Every operation | ✅ High | ❌ None |
| **Auth Caching** | First, then cached | ✅ Medium | ✅ None |
| **Superuser** | Once at startup | ⚠️ Low | ✅ None |
| **Polkit Rules** | None | ⚠️ Low | ❌ High |

**Recommendation:** Use **Auth Caching** (default) for best balance of security and convenience.

---

## 🎯 Summary

The Performance Mode Manager now supports multiple authentication strategies:

1. **✅ Default (Recommended):** Authentication caching reduces prompts automatically
2. **🔐 Superuser Mode:** Single authentication at startup (advanced users)
3. **🛡️ Polkit Rules:** Password-less operation (system administrators)

**Choose the method that best fits your security needs and workflow!**

---

## 📚 Related Documentation

- [Security Best Practices](SECURITY.md)
- [Troubleshooting Authentication](TROUBLESHOOTING.md)
- [Polkit Configuration Guide](https://www.freedesktop.org/software/polkit/docs/latest/)

---

*Last Updated: 2026-07-13*