import Parser from 'tree-sitter';
import JavaScript from 'tree-sitter-javascript';
import TypeScript from 'tree-sitter-typescript';
import Go from 'tree-sitter-go';
import { logger } from '../utils/logger';
import fs from 'fs/promises';
import path from 'path';
import { config } from '../config';

export interface CodeChunkData {
  chunkType: 'function' | 'class' | 'method' | 'file' | 'block';
  content: string;
  startLine: number;
  endLine: number;
  metadata: {
    name?: string;
    signature?: string;
    docstring?: string;
    imports?: string[];
  };
}

export class ParserService {
  private parsers: Map<string, Parser>;
  private languageExtensions: Map<string, string>;

  constructor() {
    this.parsers = new Map();
    this.languageExtensions = new Map([
      ['.js', 'javascript'],
      ['.jsx', 'javascript'],
      ['.ts', 'typescript'],
      ['.tsx', 'typescript'],
      ['.go', 'go'],
    ]);

    this.initializeParsers();
  }

  private initializeParsers() {
    // JavaScript
    const jsParser = new Parser();
    jsParser.setLanguage(JavaScript);
    this.parsers.set('javascript', jsParser);

    // TypeScript
    const tsParser = new Parser();
    tsParser.setLanguage(TypeScript.typescript);
    this.parsers.set('typescript', tsParser);

    // Go
    const goParser = new Parser();
    goParser.setLanguage(Go);
    this.parsers.set('go', goParser);

    logger.info('Tree-sitter parsers initialized for JavaScript, TypeScript, and Go');
  }

  /**
   * Detect language from file extension
   */
  detectLanguage(filePath: string): string | null {
    const ext = path.extname(filePath).toLowerCase();
    return this.languageExtensions.get(ext) || null;
  }

  /**
   * Parse file and extract semantic chunks
   */
  async parseFile(filePath: string): Promise<CodeChunkData[]> {
    try {
      const language = this.detectLanguage(filePath);
      
      if (!language) {
        logger.debug(`Unsupported language for file: ${filePath}`);
        return this.createFallbackChunks(filePath);
      }

      const parser = this.parsers.get(language);
      
      if (!parser) {
        return this.createFallbackChunks(filePath);
      }

      const content = await fs.readFile(filePath, 'utf-8');
      
      // Check file size - if too large, will be handled by createFallbackChunks
      const sizeKb = Buffer.byteLength(content) / 1024;
      if (sizeKb > config.maxFileSizeKb) {
        return this.createFallbackChunks(filePath);
      }

      const tree = parser.parse(content);
      const chunks: CodeChunkData[] = [];

      // Extract functions and classes
      this.traverseTree(tree.rootNode, content, chunks, language);

      // If no chunks found, create file-level chunk
      if (chunks.length === 0) {
        return this.createFallbackChunks(filePath);
      }

      // Validate that all chunks are within token limits
      const validatedChunks: CodeChunkData[] = [];
      for (const chunk of chunks) {
        const tokenCount = this.estimateTokens(chunk.content);
        if (tokenCount > 7000) {
          logger.warn(`Chunk too large (${tokenCount} tokens), splitting: ${filePath}`);
          // Split large chunks into smaller ones
          const splitChunks = this.splitLargeChunk(chunk, filePath);
          validatedChunks.push(...splitChunks);
        } else {
          validatedChunks.push(chunk);
        }
      }

      return validatedChunks;
    } catch (error) {
      logger.error(`Failed to parse file: ${filePath}`, error);
      return [];
    }
  }

  /**
   * Traverse AST and extract semantic units
   */
  private traverseTree(
    node: Parser.SyntaxNode,
    content: string,
    chunks: CodeChunkData[],
    language: string
  ) {
    // Language-specific node types
    const functionTypes = {
      javascript: ['function_declaration', 'arrow_function', 'method_definition'],
      typescript: ['function_declaration', 'arrow_function', 'method_definition', 'method_signature'],
      go: ['function_declaration', 'method_declaration'],
    };

    const classTypes = {
      javascript: ['class_declaration'],
      typescript: ['class_declaration', 'interface_declaration'],
      go: ['type_declaration'],
    };

    const nodeTypes = functionTypes[language as keyof typeof functionTypes] || [];
    const classNodeTypes = classTypes[language as keyof typeof classTypes] || [];

    // Check if current node is a function/method
    if (nodeTypes.includes(node.type)) {
      const chunk = this.extractChunk(node, content, 'function', language);
      if (chunk) chunks.push(chunk);
    }

    // Check if current node is a class
    if (classNodeTypes.includes(node.type)) {
      const chunk = this.extractChunk(node, content, 'class', language);
      if (chunk) chunks.push(chunk);
    }

    // Recursively traverse children
    for (const child of node.children) {
      this.traverseTree(child, content, chunks, language);
    }
  }

  /**
   * Extract chunk data from AST node
   */
  private extractChunk(
    node: Parser.SyntaxNode,
    content: string,
    type: 'function' | 'class',
    language: string
  ): CodeChunkData | null {
    try {
      const startLine = node.startPosition.row + 1;
      const endLine = node.endPosition.row + 1;
      const chunkContent = content.slice(node.startIndex, node.endIndex);

      // Extract name
      const name = this.extractName(node, language);

      // Extract signature
      const lines = chunkContent.split('\n');
      const signature = lines[0].trim();

      // Extract docstring if available
      const docstring = this.extractDocstring(node, content, language);

      return {
        chunkType: type,
        content: chunkContent,
        startLine,
        endLine,
        metadata: {
          name,
          signature,
          docstring,
        },
      };
    } catch (error) {
      logger.error('Failed to extract chunk', error);
      return null;
    }
  }

  /**
   * Extract name from node
   */
  private extractName(node: Parser.SyntaxNode, language: string): string {
    // Find name node 
    const nameNode = node.children.find(
      (child) => child.type === 'identifier' || child.type === 'name'
    );

    return nameNode?.text || 'anonymous';
  }

  /**
   * Extract docstring/comments
   */
  private extractDocstring(
    node: Parser.SyntaxNode,
    content: string,
    language: string
  ): string | undefined {
    // Look for JSDoc/comments in JavaScript/TypeScript
    if (language === 'javascript' || language === 'typescript') {
      // Check previous sibling for comment
      const prevSibling = node.previousSibling;
      if (prevSibling && prevSibling.type === 'comment') {
        return prevSibling.text;
      }
    }

    // Look for Go comments
    if (language === 'go') {
      // Check previous sibling for comment
      const prevSibling = node.previousSibling;
      if (prevSibling && prevSibling.type === 'comment') {
        return prevSibling.text;
      }
    }

    return undefined;
  }

  /**
   * Create fallback chunks for files that can't be parsed
   */
  private async createFallbackChunks(filePath: string): Promise<CodeChunkData[]> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const lines = content.split('\n');

      // Check file size - if too large, split into smaller chunks
      const sizeKb = Buffer.byteLength(content) / 1024;
      if (sizeKb > config.maxFileSizeKb) {
        // Continue with chunking instead of returning empty array
      }

      // Create chunks
      const chunks: CodeChunkData[] = [];
      const maxTokensPerChunk = 7000;
      let currentChunk: string[] = [];
      let currentTokens = 0;
      let startLine = 1;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineTokens = this.estimateTokens(line);
        
        if (currentTokens + lineTokens > maxTokensPerChunk && currentChunk.length > 0) {
          chunks.push({
            chunkType: 'block',
            content: currentChunk.join('\n'),
            startLine,
            endLine: startLine + currentChunk.length - 1,
            metadata: {
              name: `${path.basename(filePath)} (chunk ${chunks.length + 1})`,
            },
          });
          
          // Start new chunk
          currentChunk = [line];
          currentTokens = lineTokens;
          startLine = i + 1;
        } else {
          currentChunk.push(line);
          currentTokens += lineTokens;
        }
      }

      // Add the last chunk if it has content
      if (currentChunk.length > 0) {
        chunks.push({
          chunkType: 'block',
          content: currentChunk.join('\n'),
          startLine,
          endLine: lines.length,
          metadata: {
            name: `${path.basename(filePath)} (chunk ${chunks.length + 1})`,
          },
        });
      }
      return chunks;
    } catch (error) {
      logger.error(`Failed to create fallback chunks for: ${filePath}`, error);
      return [];
    }
  }

  /**
   * Estimate token count for a line of text
   */
  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 3);
  }

  /**
   * Split a large chunk into smaller chunks
   */
  private splitLargeChunk(chunk: CodeChunkData, filePath: string): CodeChunkData[] {
    const lines = chunk.content.split('\n');
    const chunks: CodeChunkData[] = [];
    const maxTokensPerChunk = 7000;
    let currentChunk: string[] = [];
    let currentTokens = 0;
    let startLine = chunk.startLine;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineTokens = this.estimateTokens(line);
      
      if (currentTokens + lineTokens > maxTokensPerChunk && currentChunk.length > 0) {
        chunks.push({
          chunkType: 'block',
          content: currentChunk.join('\n'),
          startLine,
          endLine: startLine + currentChunk.length - 1,
          metadata: {
            ...chunk.metadata,
            name: `${chunk.metadata.name || path.basename(filePath)} (split ${chunks.length + 1})`,
          },
        });
        
        currentChunk = [line];
        currentTokens = lineTokens;
        startLine = chunk.startLine + i;
      } else {
        currentChunk.push(line);
        currentTokens += lineTokens;
      }
    }

    // Add the last chunk
    if (currentChunk.length > 0) {
      chunks.push({
        chunkType: 'block',
        content: currentChunk.join('\n'),
        startLine,
        endLine: chunk.endLine,
        metadata: {
          ...chunk.metadata,
          name: `${chunk.metadata.name || path.basename(filePath)} (split ${chunks.length + 1})`,
        },
      });
    }
    return chunks;
  }

  /**
   * Get all code files from a directory recursively
   */
  async getCodeFiles(dirPath: string): Promise<string[]> {
    const codeFiles: string[] = [];
    
    // Extensions we want to index
    const codeExtensions = ['.js', '.jsx', '.ts', '.tsx', '.go'];
    
    // Directories to ignore
    const ignorePatterns = [
      'node_modules',
      '.git',
      'dist',
      'build',
      'coverage',
      '.next',
      '__pycache__',
      'vendor',
      'target',
    ];

    // Test file patterns to ignore
    const testFilePatterns = [
      /\.test\./i,           // *.test.js, *.test.ts, etc.
      /\.spec\./i,           // *.spec.js, *.spec.ts, etc.
      /\.test$/i,            // *.test files
      /\.spec$/i,            // *.spec files
      /test\//i,             // files in test/ directory
      /tests\//i,            // files in tests/ directory
      /__tests__\//i,        // files in __tests__/ directory
      /\.test\.js$/i,        // *.test.js
      /\.test\.ts$/i,        // *.test.ts
      /\.test\.jsx$/i,       // *.test.jsx
      /\.test\.tsx$/i,       // *.test.tsx
      /\.spec\.js$/i,        // *.spec.js
      /\.spec\.ts$/i,        // *.spec.ts
      /\.spec\.jsx$/i,       // *.spec.jsx
      /\.spec\.tsx$/i,       // *.spec.tsx
      /\.e2e\./i,            // e2e test files
      /\.integration\./i,    // integration test files
      /\.unit\./i,           // unit test files
      /\.mock\./i,           // mock files
      /\.stub\./i,           // stub files
      /\.fixture\./i,        // fixture files
      /\.setup\./i,          // setup files
      /\.teardown\./i,       // teardown files
    ];

    async function walk(dir: string) {
      const entries = await fs.readdir(dir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          // Skip ignored directories
          if (ignorePatterns.some((pattern) => entry.name === pattern)) {
            continue;
          }
          await walk(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name);
          if (codeExtensions.includes(ext)) {
            // Check if file matches any test file patterns (only if skipTestFiles is enabled)
            const isTestFile = config.skipTestFiles && testFilePatterns.some(pattern => pattern.test(fullPath));
            
            if (!isTestFile) {
              codeFiles.push(fullPath);
            } else {
              logger.debug(`Skipping test file: ${fullPath}`);
            }
          }
        }
      }
    }

    await walk(dirPath);
    return codeFiles;
  }
}

export const parserService = new ParserService();


