import { Octokit } from '@octokit/rest';
import simpleGit, { SimpleGit } from 'simple-git';
import { config } from '../config';
import { logger } from '../utils/logger';
import path from 'path';
import fs from 'fs/promises';

export interface Repository {
  name: string;
  fullName: string;
  url: string;
  cloneUrl: string;
  defaultBranch: string;
  language: string;
  description: string;
}

export class GitHubService {
  private octokit: Octokit;
  private git: SimpleGit;

  constructor() {
    if (!config.githubToken) {
      logger.warn('GitHub token not configured. GitHub integration will be limited.');
    }

    this.octokit = new Octokit({
      auth: config.githubToken,
      request: {
        timeout: 30000, // 30 second timeout
        retries: 3,
      },
    });

    this.git = simpleGit();
  }

  /**
   * List all repositories in the organization
   */
  async listOrgRepositories(org?: string): Promise<Repository[]> {
    try {
      const orgName = org || config.githubOrg;
      
      if (!orgName) {
        throw new Error('GitHub organization not configured');
      }

      logger.info(`Fetching repositories for organization: ${orgName}`);

      const repos: Repository[] = [];
      let page = 1;
      const perPage = 100;

      while (true) {
        try {
          const { data } = await this.octokit.repos.listForOrg({
            org: orgName,
            per_page: perPage,
            page,
            sort: 'updated',
          });

          if (data.length === 0) break;

          repos.push(
            ...data.map((repo) => ({
              name: repo.name,
              fullName: repo.full_name,
              url: repo.html_url,
              cloneUrl: repo.clone_url || '',
              defaultBranch: repo.default_branch || 'main',
              language: repo.language || 'unknown',
              description: repo.description || '',
            }))
          );

          if (data.length < perPage) break;
          page++;
        } catch (error: any) {
          if (error.status === 403 && error.message.includes('rate limit')) {
            logger.warn('GitHub rate limit exceeded, waiting before retry...');
            await new Promise(resolve => setTimeout(resolve, 60000)); // Wait 1 minute
            continue;
          }
          throw error;
        }
      }

      logger.info(`Found ${repos.length} repositories`);
      return repos;
    } catch (error) {
      logger.error('Failed to list org repositories', error);
      throw error;
    }
  }

  /**
   * Get a specific repository
   */
  async getRepository(owner: string, repo: string): Promise<Repository> {
    try {
      const { data } = await this.octokit.repos.get({
        owner,
        repo,
      });

      return {
        name: data.name,
        fullName: data.full_name,
        url: data.html_url,
        cloneUrl: data.clone_url,
        defaultBranch: data.default_branch,
        language: data.language || 'unknown',
        description: data.description || '',
      };
    } catch (error) {
      logger.error(`Failed to get repository ${owner}/${repo}`, error);
      throw error;
    }
  }

  /**
   * Clone a repository to local storage
   */
  async cloneRepository(cloneUrl: string, repoName: string): Promise<string> {
    try {
      const repoPath = path.join(config.reposDir, repoName);

      // Check if directory exists
      try {
        await fs.access(repoPath);
        logger.info(`Repository already exists at ${repoPath}, pulling latest changes...`);
        
        const git = simpleGit(repoPath);
        await git.pull();
        
        return repoPath;
      } catch {
        // Directory doesn't exist, clone it
        logger.info(`Cloning repository to ${repoPath}...`);
        
        await fs.mkdir(config.reposDir, { recursive: true });

        const urlWithAuth = config.githubToken
          ? cloneUrl.replace('https://', `https://${config.githubToken}@`)
          : cloneUrl;

        await this.git.clone(urlWithAuth, repoPath, ['--depth', '1']);
        
        logger.info('Repository cloned successfully');
        return repoPath;
      }
    } catch (error) {
      logger.error('Failed to clone repository', error);
      throw error;
    }
  }

  /**
   * Get the latest commit hash
   */
  async getLatestCommitHash(repoPath: string): Promise<string> {
    try {
      const git = simpleGit(repoPath);
      const log = await git.log(['-1']);
      return log.latest?.hash || '';
    } catch (error) {
      logger.error('Failed to get latest commit hash', error);
      throw error;
    }
  }

  /**
   * Get changed files since last commit
   */
  async getChangedFiles(repoPath: string, sinceCommit?: string): Promise<string[]> {
    try {
      const git = simpleGit(repoPath);
      
      if (sinceCommit) {
        const diff = await git.diff(['--name-only', `${sinceCommit}..HEAD`]);
        return diff.split('\n').filter(Boolean);
      }
      
      const files = await git.raw(['ls-files']);
      return files.split('\n').filter(Boolean);
    } catch (error) {
      logger.error('Failed to get changed files', error);
      throw error;
    }
  }
}

export const githubService = new GitHubService();


