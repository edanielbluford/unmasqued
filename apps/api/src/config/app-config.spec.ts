import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './app-config.js';

describe('loadConfig', () => {
  it('uses development defaults when nothing is set', () => {
    expect(loadConfig({})).toEqual({ nodeEnv: 'development', host: '127.0.0.1', port: 3000 });
  });

  it('reads and converts the environment variables', () => {
    expect(loadConfig({ NODE_ENV: 'production', API_HOST: '0.0.0.0', API_PORT: '8080' })).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
    });
  });

  it('treats blank values as unset', () => {
    expect(loadConfig({ API_HOST: '  ', API_PORT: '' })).toMatchObject({ host: '127.0.0.1', port: 3000 });
  });

  it.each([
    ['API_PORT', { API_PORT: 'eighty' }],
    ['API_PORT', { API_PORT: '70000' }],
    ['API_PORT', { API_PORT: '30.5' }],
    ['NODE_ENV', { NODE_ENV: 'staging' }],
  ])('rejects an invalid %s', (name, env) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(new RegExp(`${name}:`));
  });

  it('lists every problem at once without repeating the values', () => {
    try {
      loadConfig({ NODE_ENV: 'staging', API_PORT: 'secret-looking-value' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.problems).toHaveLength(2);
      expect(configError.message).not.toContain('secret-looking-value');
    }
  });
});
