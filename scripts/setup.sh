#!/bin/bash

# Codebase Q&A Agent - Setup Script
# This script helps you set up the project quickly

set -e

# Change to project root directory
cd "$(dirname "$0")/.."

echo "Setting up Codebase Q&A Agent..."
echo ""

# Check Node.js version
NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
    echo "Node.js 20 is required. Current version: $(node -v)"
    exit 1
fi
echo "Node.js version: $(node -v)"

# Check npm
if ! command -v npm &> /dev/null; then
    echo "npm is not installed"
    exit 1
fi
echo "npm version: $(npm -v)"

# Install dependencies
echo ""
echo "Installing dependencies..."
npm install

# Create .env file if it doesn't exist
if [ ! -f .env ]; then
    echo ""
    echo "Creating .env file from template..."
    cp env.example .env
    echo ".env file created"
    echo ""
    echo "Please edit .env and add your API keys:"
    echo "   - SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY"
    echo "   - OPENAI_API_KEY"
    echo "   - GITHUB_TOKEN (optional)"
else
    echo ""
    echo ".env file already exists"
fi

# Create repos directory
echo ""
echo "Creating repos directory..."
mkdir -p repos
echo "repos directory created"

# Build the project
echo ""
echo "Building TypeScript..."
npm run build

echo ""
echo "Setup complete!"
echo ""
echo "Next steps:"
echo ""
echo "1. Edit .env and add your API keys"
echo "   nano .env"
echo ""
echo "2. Set up Supabase database:"
echo "   - Go to https://app.supabase.com"
echo "   - Open SQL Editor"
echo "   - Run the script from: supabase/schema.sql"
echo ""
echo "3. Start the development server:"
echo "   npm run dev"
echo ""
echo "4. Test the API:"
echo "   curl http://localhost:3000/health"
echo ""
echo "For more information, see README.md"
echo ""


