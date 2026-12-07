#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './network.js';
import { createServer } from './server.js';

await createServer(loadConfig()).connect(new StdioServerTransport());
