# Create GitHub Repository for Errands App

## Quick Steps

### 1. Create Repository on GitHub

1. Go to [github.com](https://github.com) and sign in
2. Click the **+** icon in top right → **New repository**
3. Fill in the details:
   - **Repository name**: `errands-app` (or your preferred name)
   - **Description**: "Mobile marketplace for errands, jobs, and services in Zambia"
   - **Visibility**: Choose **Private** (recommended) or **Public**
   - ❌ **Do NOT** initialize with README, .gitignore, or license (we already have these)
4. Click **Create repository**

### 2. Add All Changes

```powershell
# From the my-app directory
cd c:\Users\matth\errands\my-app

# Add all files
git add .

# Commit the changes
git commit -m "Initial commit: Errands marketplace app with subscription model"
```

### 3. Connect to GitHub

After creating the repo on GitHub, you'll see instructions. Use these commands:

```powershell
# Replace YOUR_USERNAME with your GitHub username
# Replace errands-app with your repository name

git remote add origin https://github.com/YOUR_USERNAME/errands-app.git

# Push to GitHub
git branch -M main
git push -u origin main
```

## Alternative: Use GitHub CLI (Recommended)

If you want to install GitHub CLI for easier repo management:

### Install GitHub CLI

```powershell
# Using winget (Windows Package Manager)
winget install --id GitHub.cli

# Or download from: https://cli.github.com
```

### Create Repo with CLI

```powershell
# Login to GitHub
gh auth login

# Create repository (private)
gh repo create errands-app --private --source=. --remote=origin --push

# Or create public repository
gh repo create errands-app --public --source=. --remote=origin --push
```

## What Gets Pushed

Your repository will include:
- ✅ Complete React Native + Expo app
- ✅ Supabase migrations and patches
- ✅ Database schemas (errands, marketplace, laundry, subscriptions)
- ✅ All UI components and screens
- ✅ Authentication and authorization
- ✅ Payment integration (Bila)
- ✅ Documentation files
- ❌ `.env` file (excluded via .gitignore - GOOD!)
- ❌ `node_modules` (excluded - GOOD!)

## Important: Protect Secrets

**Before pushing**, ensure these files are in `.gitignore`:

```gitignore
# Already in .gitignore (verify):
.env
.env.local
*.env

# Supabase secrets
supabase/.env
```

### Check for Exposed Secrets

```powershell
# Check if .env is tracked
git status

# If .env shows up, remove it from tracking:
git rm --cached .env
git commit -m "Remove .env from tracking"
```

## Repository Structure

```
errands-app/
├── src/                    # React Native app source
│   ├── app/               # Expo Router screens
│   ├── components/        # Reusable UI components
│   ├── lib/              # API clients, utilities
│   ├── hooks/            # Custom React hooks
│   └── store/            # State management (Zustand)
├── supabase/             # Database & backend
│   ├── migrations/       # Database migrations
│   ├── patches/          # Feature patches
│   └── functions/        # Edge Functions (Bila payments)
├── assets/               # Images, fonts
└── docs/                 # Documentation
```

## Add Repository Description

After creating the repo, add these topics on GitHub:

**Topics**: `react-native`, `expo`, `supabase`, `marketplace`, `zambia`, `mobile-app`, `typescript`, `postgresql`

## Clone on Another Machine

```powershell
# Clone the repository
git clone https://github.com/YOUR_USERNAME/errands-app.git
cd errands-app

# Install dependencies
npm install

# Copy .env.example to .env and fill in values
cp .env.example .env

# Start development
npm start
```

## Suggested README Updates

Add these badges to your README:

```markdown
# Errands - Marketplace App

[![React Native](https://img.shields.io/badge/React%20Native-0.74-blue.svg)](https://reactnative.dev/)
[![Expo](https://img.shields.io/badge/Expo-~51.0-000020.svg)](https://expo.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue.svg)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-green.svg)](https://supabase.com/)
```

## Branching Strategy (Optional)

```powershell
# Create development branch
git checkout -b develop
git push -u origin develop

# Create feature branches
git checkout -b feature/new-feature
```

## Troubleshooting

### Large Files Error

If you get "file too large" error:

```powershell
# Find large files
Get-ChildItem -Recurse | Where-Object {$_.Length -gt 50MB} | Select-Object FullName, Length

# Add to .gitignore if needed
```

### Authentication Failed

If push fails with auth error:

1. Use Personal Access Token instead of password
2. Generate token: GitHub Settings → Developer settings → Personal access tokens
3. Use token as password when prompted

### Already Exists Error

If repo name is taken:

```powershell
# Remove remote and try different name
git remote remove origin

# Create with different name
gh repo create errands-marketplace-app --private --source=. --remote=origin --push
```

## Next Steps After Push

1. **Set up branch protection** (Settings → Branches)
2. **Enable GitHub Actions** for CI/CD
3. **Add collaborators** (Settings → Collaborators)
4. **Create issues** for planned features
5. **Set up project board** for task management

## Collaboration

To invite team members:

1. Go to repository **Settings**
2. Click **Collaborators and teams**
3. Click **Add people**
4. Enter GitHub username or email

## Keep .env Secure

**Never commit `.env` files!** Use these instead:

1. **.env.example** - Template with dummy values (commit this)
2. **GitHub Secrets** - For CI/CD pipelines
3. **Team docs** - Share real values securely (1Password, etc.)

## Resources

- [GitHub Docs](https://docs.github.com)
- [Git Basics](https://git-scm.com/book/en/v2)
- [GitHub CLI](https://cli.github.com)
- [.gitignore Templates](https://github.com/github/gitignore)
