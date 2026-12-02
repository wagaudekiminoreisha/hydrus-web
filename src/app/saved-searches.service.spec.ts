import { LocalStorageService } from 'ngx-localstorage';
import { HydrusSearchTags } from './hydrus-tags';
import { defaultSort } from './hydrus-sort';
import { SavedSearchesService, savedSearchTag } from './saved-searches.service';

describe('Saved search queries', () => {
  let service: SavedSearchesService;
  let storage: LocalStorageService;
  let data: unknown;
  beforeEach(() => {
    data = null;
    storage = {get: () => data, set: (_key: string, value: unknown) => {data = JSON.parse(JSON.stringify(value));}} as unknown as LocalStorageService;
    service = new SavedSearchesService(storage);
  });

  it('persists AND, OR, exclusions, predicates and optional search context across reloads', () => {
    const tags: HydrusSearchTags = ['artist:alice', ['blue', 'green'], '-nsfw', 'system:width > 1000'];
    const saved = service.save({name: 'Favorite art', prefix: 'art', tags, context: {sort: defaultSort, tagServiceKey: 'tags', fileServiceKey: 'files', hybrid: false}});
    (tags[1] as string[]).push('unrelated');
    const restored = new SavedSearchesService(storage).find('saved:art');
    expect(restored.id).toBe(saved.id);
    expect(JSON.stringify(restored.tags)).toBe(JSON.stringify(['artist:alice', ['blue', 'green'], '-nsfw', 'system:width > 1000']));
    expect(restored.context.fileServiceKey).toBe('files');
  });

  it('composes a saved AND query inside an OR without broadening the result', () => {
    const saved = service.save({name: 'Pair', prefix: 'pair', tags: ['a', 'b']});
    const expanded = service.expand([[savedSearchTag(saved.id), 'c']]);
    for(let bits = 0; bits < 8; bits++) {
      const truth = {a: !!(bits & 1), b: !!(bits & 2), c: !!(bits & 4)};
      const actual = expanded.every(clause => typeof clause === 'string' ? truth[clause] : (clause as string[]).some(tag => truth[tag]));
      expect(actual).toBe((truth.a && truth.b) || truth.c);
    }
  });

  it('adds a saved query using AND and resolves both typed names and stable IDs', () => {
    const saved = service.save({name: 'Portraits', prefix: 'portraits', tags: [['artist:a', 'artist:b'], 'system:inbox']});
    expect(JSON.stringify(service.expand(['extra', 'saved:portraits']))).toBe(JSON.stringify(['extra', ['artist:a', 'artist:b'], 'system:inbox']));
    service.save({...saved, name: 'Renamed', prefix: 'new-name'});
    expect(service.expand([savedSearchTag(saved.id)]).length).toBe(2);
  });

  it('rejects duplicate prefixes and missing queries rather than sending them to Hydrus', () => {
    service.save({name: 'One', prefix: 'one', tags: ['a']});
    expect(() => service.save({name: 'Two', prefix: 'one', tags: ['b']})).toThrow();
    expect(() => service.expand(['saved:missing'])).toThrow();
    expect(() => service.save({name: 'Broken', prefix: 'broken', tags: [[]]})).toThrow();
  });

  it('captures referenced queries as snapshots, so editing one does not change another', () => {
    const first = service.save({name: 'First', prefix: 'first', tags: ['a']});
    const second = service.save({name: 'Second', prefix: 'second', tags: ['saved:first', 'b']});
    service.save({...first, tags: ['changed']});
    expect(JSON.stringify(service.expand([savedSearchTag(second.id)]))).toBe(JSON.stringify(['a', 'b']));
    service.remove(first.id);
    expect(() => service.expand([savedSearchTag(first.id)])).toThrow();
    expect(service.expand([savedSearchTag(second.id)]).length).toBe(2);
  });

  it('ignores malformed saved data on startup', () => {
    data = [{id: 'bad', name: 'Bad', prefix: 'bad', tags: [[]]}, {oops: true}];
    expect(new SavedSearchesService(storage).searches$.value.length).toBe(0);
  });
});
