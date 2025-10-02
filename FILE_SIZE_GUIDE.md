# 📁 File Size Configuration Guide

## 🎯 Recommended File Size Limits

Choose the limit that best fits your project size:

### **Small Projects** (Startups, Personal Projects)
```bash
export MAX_FILE_SIZE_KB=2000  # 2MB
```
- **Good for**: Personal projects, small startups
- **Typical files**: React components, utility functions
- **Performance**: Fast indexing, low memory usage

### **Medium Projects** (Most Recommended)
```bash
export MAX_FILE_SIZE_KB=5000  # 5MB (Default)
```
- **Good for**: Most commercial applications
- **Typical files**: Large components, generated code, data files
- **Performance**: Balanced speed and coverage

### **Large Projects** (Enterprise Applications)
```bash
export MAX_FILE_SIZE_KB=10000  # 10MB
```
- **Good for**: Enterprise applications, monorepos
- **Typical files**: Large generated files, data dumps, legacy code
- **Performance**: Slower indexing but complete coverage

### **Enterprise Projects** (Massive Codebases)
```bash
export MAX_FILE_SIZE_KB=20000  # 20MB
```
- **Good for**: Massive enterprise systems, data-heavy applications
- **Typical files**: Large data files, generated schemas, legacy systems
- **Performance**: Slower but handles everything

## 🔧 Configuration Examples

### **Environment Variables**
```bash
# For a startup project
export MAX_FILE_SIZE_KB=2000

# For an enterprise project
export MAX_FILE_SIZE_KB=10000

# For a data-heavy project
export MAX_FILE_SIZE_KB=20000
```

### **Docker Environment**
```yaml
environment:
  - MAX_FILE_SIZE_KB=5000
```

### **Production Deployment**
```bash
# Set in your deployment environment
export MAX_FILE_SIZE_KB=5000
```

## 📊 Performance Impact

| File Size Limit | Indexing Speed | Memory Usage | Coverage |
|----------------|----------------|--------------|----------|
| 2MB            | ⚡⚡⚡ Very Fast | 💚 Low      | 🟡 Good   |
| 5MB (Default)  | ⚡⚡ Fast      | 💚 Low      | 🟢 Excellent |
| 10MB           | ⚡ Moderate    | 🟡 Medium    | 🟢 Excellent |
| 20MB           | 🐌 Slower      | 🔴 High      | 🟢 Complete |

## 🚀 Best Practices

### **Start Conservative**
1. Begin with 5MB (default)
2. Monitor indexing performance
3. Increase if you see files being skipped
4. Decrease if indexing is too slow

### **Monitor Your Files**
```bash
# Check what files are being skipped
grep "Skipping large file" logs/app.log

# Check file sizes in your repo
find . -name "*.ts" -o -name "*.js" | xargs ls -la | sort -k5 -nr | head -10
```

### **Optimize Your Codebase**
- Split very large files into smaller modules
- Move generated files to separate directories
- Use `.gitignore` patterns to exclude unnecessary files

## 🔍 Troubleshooting

### **Files Still Being Skipped?**
- Increase `MAX_FILE_SIZE_KB` gradually
- Check if files are actually needed for indexing
- Consider splitting very large files

### **Indexing Too Slow?**
- Decrease `MAX_FILE_SIZE_KB`
- Check your network connection to OpenAI
- Consider using smaller batch sizes

### **Memory Issues?**
- Decrease `MAX_FILE_SIZE_KB`
- Reduce `MAX_CONCURRENT_REPOS`
- Monitor system memory usage

## 📈 Monitoring

### **Check Current Configuration**
```bash
curl -X GET "http://localhost:3000/api/config" | jq
```

### **Monitor Indexing Progress**
```bash
curl -X GET "http://localhost:3000/api/index/progress" | jq
```

### **Check Repository Status**
```bash
curl -X GET "http://localhost:3000/api/repositories" | jq
```

## 🎯 Quick Start

For most projects, the default 5MB limit is perfect. Only change it if you have specific needs:

```bash
# Keep default (recommended for most projects)
# No configuration needed

# For large enterprise projects
export MAX_FILE_SIZE_KB=10000

# For small personal projects
export MAX_FILE_SIZE_KB=2000
```

The system will automatically handle chunking and token limits regardless of your file size limit!
