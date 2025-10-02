import OpenAI from 'openai';
import { config } from '../config';
import { logger } from '../utils/logger';
import { embeddingService } from './embedding.service';
import { supabaseService } from '../database/supabase.client';
import { tokenUtils } from '../utils/token.utils';

export interface QueryResult {
  answer: string;
  sources: Array<{
    repoName: string;
    filePath: string;
    startLine: number;
    endLine: number;
    content: string;
    similarity: number;
  }>;
  model: string;
  tokensUsed?: number;
}

export class QueryService {
  private openai: OpenAI;

  constructor() {
    this.openai = new OpenAI({
      apiKey: config.openaiApiKey,
    });
  }

  /**
   * Answer a question about the codebase
   */
  async answerQuestion(
    question: string,
    options: {
      repoFilter?: string;
      languageFilter?: string;
      topK?: number;
      temperature?: number;
    } = {}
  ): Promise<QueryResult> {
    try {
      logger.info(`Processing query: "${question}"`);

      // Step 1: Generate embedding for the question
      const queryEmbedding = await embeddingService.generateEmbedding(question);

      // Step 2: Search for relevant code chunks
      logger.info(`Searching with repo filter: ${options.repoFilter}`);
      const matches = await supabaseService.searchSimilarChunks(queryEmbedding, {
        matchThreshold: 0.4,
        matchCount: options.topK || 20,
        filterRepo: options.repoFilter,
        filterLanguage: options.languageFilter,
      });

      if (!matches || matches.length === 0) {
        logger.warn(`No matches found for query: "${question}" with threshold 0.4`);
        return {
          answer: "I couldn't find any relevant code to answer your question. Try rephrasing or check if the repositories are indexed.",
          sources: [],
          model: config.llmModel,
        };
      }

      logger.info(`Found ${matches.length} relevant code chunks`);

      // Step 3: Prepare context for LLM
      const context = this.prepareContextWithTokenLimit(matches, question);

      // Step 4: Generate answer using LLM
      const systemPrompt = `You are an expert code assistant. Your role is to answer questions about a codebase by analyzing the relevant code snippets provided.

Guidelines:
- Provide clear, accurate answers based only on the code provided
- Reference specific files and line numbers when relevant, formatted like: \`repo/path/file.ts:42-50\`.
- Explain complex code in simple terms
- Structure answers with:
  Answer: concise summary
  Code Reference: specific lines/files
  Explanation: simple, step-by-step reasoning
- If you're unsure or the code doesn't fully answer the question, say so
- Use markdown for formatting
- Avoid inventing or assuming unseen code.`;

      const userPrompt = `Question: ${question}

Relevant code from the codebase:

${context}

Please answer the question based on the code above. Include specific file references and line numbers in your answer.`;

      // Validate total token count
      const totalTokens = tokenUtils.countTokens(systemPrompt + userPrompt);
      const maxContextTokens = tokenUtils.calculateMaxContextTokens();
      
      let result: QueryResult;
      if (totalTokens > maxContextTokens) {
        logger.warn(`Context too large: ${totalTokens} tokens (limit: ${maxContextTokens}). Truncating context.`);
        const truncatedContext = tokenUtils.truncateToTokenLimit(context, maxContextTokens - tokenUtils.countTokens(systemPrompt + `Question: ${question}\n\nRelevant code from the codebase:\n\n`));
        const truncatedUserPrompt = `Question: ${question}

Relevant code from the codebase:

${truncatedContext}

Please answer the question based on the code above. Include specific file references and line numbers in your answer.`;
        
        result = await this.makeLLMRequest(systemPrompt, truncatedUserPrompt, options.temperature);
      } else {
        result = await this.makeLLMRequest(systemPrompt, userPrompt, options.temperature);
      }

      // Format sources
      const sources = matches.map((match: any) => ({
        repoName: match.repo_name,
        filePath: match.file_path,
        startLine: match.start_line,
        endLine: match.end_line,
        content: match.content.slice(0, 500),
        similarity: match.similarity,
      }));

      return {
        ...result,
        sources,
      };
    } catch (error) {
      logger.error('Failed to answer question', error);
      logger.error('Error details:', JSON.stringify(error, null, 2));
      
      if (error instanceof Error) {
        if (error.message.includes('rate limit')) {
          throw new Error('Rate limit exceeded. Please try again in a few minutes.');
        } else if (error.message.includes('context length')) {
          throw new Error('Context too large. Please try a more specific question or reduce the number of results.');
        } else if (error.message.includes('insufficient_quota')) {
          throw new Error('API quota exceeded. Please check your OpenAI account.');
        }
      }
      
      throw error;
    }
  }

  /**
   * Prepare context from matched code chunks
   */
  private prepareContextWithTokenLimit(matches: any[], question: string): string {
    logger.info(`prepareContextWithTokenLimit called with ${matches.length} matches`);
    logger.info(`Question: ${question}`);
    if (matches[0]) {
      logger.info(`First match: ${matches[0].repo_name}/${matches[0].file_path}, content length: ${matches[0].content?.length || 0}`);
    } else {
      logger.info('No matches found');
    }

    const maxContextTokens = tokenUtils.calculateMaxContextTokens();
    const questionTokens = tokenUtils.countTokens(question);
    const systemPromptTokens = 200;
    const reservedTokens = 100;
    const availableTokens = maxContextTokens - questionTokens - systemPromptTokens - reservedTokens;

    logger.info(`Token calculations: maxContext=${maxContextTokens}, question=${questionTokens}, system=${systemPromptTokens}, reserved=${reservedTokens}, available=${availableTokens}`);

    let context = '';
    let usedTokens = 0;
    const includedMatches: any[] = [];

    // Add matches one by one until we hit the token limit
    for (const match of matches) {
      const matchText = this.formatMatch(match, includedMatches.length + 1);
      const matchTokens = tokenUtils.countTokens(matchText);
      
      logger.info(`Processing match ${includedMatches.length + 1}: textLength=${matchText.length}, tokens=${matchTokens}, used=${usedTokens}, available=${availableTokens}, willFit=${usedTokens + matchTokens <= availableTokens}`);
      
      if (usedTokens + matchTokens <= availableTokens) {
        context += matchText;
        usedTokens += matchTokens;
        includedMatches.push(match);
      } else {
        logger.warn(`Stopping at match ${includedMatches.length + 1} due to token limit. Used ${usedTokens}/${availableTokens} tokens.`);
        break;
      }
    }
    return context;
  }

  /**
   * Format a single match for context
   */
  private formatMatch(match: any, index: number): string {
    const header = `\n--- [${index}] ${match.repo_name}/${match.file_path}:${match.start_line}-${match.end_line} (similarity: ${(match.similarity * 100).toFixed(1)}%) ---`;
    
    let content = match.content;
    
    // Add metadata if available
    if (match.metadata?.name) {
      content = `// ${match.chunk_type}: ${match.metadata.name}\n${content}`;
    }
    
    if (match.metadata?.docstring) {
      content = `// Docs: ${match.metadata.docstring}\n${content}`;
    }

    const result = `${header}\n${content}\n`;

    return result;
  }

  /**
   * Make LLM request using Responses API
   */
  private async makeLLMRequest(systemPrompt: string, userPrompt: string, temperature?: number): Promise<QueryResult> {
    try {
      const modelToUse = config.llmModel;
      const requestParams: any = {
        model: modelToUse,
        input: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_output_tokens: 4500,
      };
      
      // Add reasoning_effort for GPT-5
      if (modelToUse === 'gpt-5') {
        requestParams.reasoning = {
          effort: 'low'
        };
      }
      
      const response = await this.openai.responses.create(requestParams);

      const answer = response.output_text;

      if (!answer) {
        logger.warn('No content generated by LLM', {
          model: modelToUse,
          response: response
        });
      }

      return {
        answer: answer || 'No answer generated.',
        sources: [], // Will be populated by caller
        model: config.llmModel,
        tokensUsed: response.usage?.total_tokens,
      };
    } catch (error) {
      logger.error('LLM request failed', error);
      if (error instanceof Error) {
        if (error.message.includes('rate_limit_exceeded')) {
          throw new Error('Rate limit exceeded. Please try again in a few minutes.');
        } else if (error.message.includes('context_length_exceeded')) {
          throw new Error('Context too large. Please try a more specific question.');
        } else if (error.message.includes('insufficient_quota')) {
          throw new Error('API quota exceeded. Please check your OpenAI account.');
        } else if (error.message.includes('invalid_api_key')) {
          throw new Error('Invalid API key. Please check your OpenAI configuration.');
        }
      }
      
      throw error;
    }
  }

  /**
   * Get suggestions for improving a code snippet
   */
  async getCodeSuggestions(code: string, language: string): Promise<string> {
    try {
      const requestParams: any = {
        model: config.llmModel,
        input: [
          {
            role: 'system',
            content: 'You are an expert code reviewer. Provide constructive feedback and suggestions for improvement.',
          },
          {
            role: 'user',
            content: `Review this ${language} code and provide suggestions:\n\n\`\`\`${language}\n${code}\n\`\`\``,
          },
        ],
        max_output_tokens: 4500,
      };

      // Add reasoning_effort for GPT-5
      if (config.llmModel === 'gpt-5') {
        requestParams.reasoning = {
          effort: 'low'
        };
      }

      const response = await this.openai.responses.create(requestParams);

      return response.output_text || 'No suggestions generated.';
    } catch (error) {
      logger.error('Failed to get code suggestions', error);
      throw error;
    }
  }
}

export const queryService = new QueryService();


