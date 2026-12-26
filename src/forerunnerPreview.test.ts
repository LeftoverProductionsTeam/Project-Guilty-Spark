import { afterEach, describe, expect, it } from 'vitest';
import { getForerunnerPreview, setForerunnerPreview, subscribeForerunnerPreview } from './forerunnerPreview';

describe('Forerunner preview requests', () => {
  afterEach(() => setForerunnerPreview('default'));

  it('starts with the runtime default and drops unknown choices', () => {
    expect(getForerunnerPreview()).toBe('default');
    setForerunnerPreview('path');
    expect(getForerunnerPreview()).toBe('path');
    setForerunnerPreview('unsupported');
    expect(getForerunnerPreview()).toBe('default');
  });

  it('shares changes across mounted Play controls until they unsubscribe', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeForerunnerPreview(() => seen.push(getForerunnerPreview()));
    setForerunnerPreview('ray');
    setForerunnerPreview('ray');
    setForerunnerPreview('path');
    unsubscribe();
    setForerunnerPreview('default');
    expect(seen).toEqual(['ray', 'path']);
  });
});
