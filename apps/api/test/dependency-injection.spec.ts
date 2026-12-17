import 'reflect-metadata';
import { Inject, Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { APP_CONFIG, type AppConfig } from '../src/config/app-config.js';
import { TEST_CONFIG } from './create-test-app.js';

@Injectable()
class Clock {
  now(): string {
    return 'now';
  }
}

@Injectable()
class UsesClassInjection {
  constructor(readonly clock: Clock) {}
}

@Injectable()
class UsesConfig {
  constructor(@Inject(APP_CONFIG) readonly config: AppConfig) {}
}

// Guards the test toolchain: Nest resolves constructor parameters from the
// metadata emitted for decorators, so the test transform must emit it too.
describe('dependency injection under the test runner', () => {
  it('injects providers by constructor parameter type', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [Clock, UsesClassInjection],
    }).compile();

    expect(moduleRef.get(UsesClassInjection).clock.now()).toBe('now');
  });

  it('makes the validated configuration available everywhere', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(TEST_CONFIG)],
      providers: [UsesConfig],
    }).compile();

    expect(moduleRef.get(UsesConfig).config).toEqual(TEST_CONFIG);
  });
});
