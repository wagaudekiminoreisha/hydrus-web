import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { LocalStorageService } from 'ngx-localstorage';
import { HydrusSearchTag, HydrusSearchTags } from './hydrus-tags';
import { HydrusSortType, SortInfo } from './hydrus-sort';
import { anyImageSearch } from './image-search';

const STORAGE_KEY = 'savedSearchesV1';
const ID_PREFIX = 'hydrus-web:saved-search:';

export interface SavedSearchContext {
  sort: SortInfo;
  fileServiceKey: string;
  tagServiceKey: string;
  hybrid: boolean;
}
export interface SavedSearch {
  id: string;
  name: string;
  prefix: string;
  tags: HydrusSearchTags;
  context?: SavedSearchContext;
}

export function cloneSavedQuery(tags: HydrusSearchTags): HydrusSearchTags {
  return tags.map(tag => typeof tag === 'string' ? tag : cloneSavedQuery(tag));
}
export function savedSearchTag(id: string) { return ID_PREFIX + id; }
export function savedSearchPrefix(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}
function validTags(value: unknown, depth = 0): value is HydrusSearchTags {
  return depth < 32 && Array.isArray(value) && (depth === 0 || value.length > 0) && value.every(tag => typeof tag === 'string' || validTags(tag, depth + 1));
}
function validContext(value: any): value is SavedSearchContext {
  return !!value?.sort && HydrusSortType[value.sort.sortType] !== undefined && typeof value.sort.sortAsc === 'boolean'
    && typeof value.fileServiceKey === 'string' && typeof value.tagServiceKey === 'string' && typeof value.hybrid === 'boolean';
}

@Injectable({providedIn: 'root'})
export class SavedSearchesService {
  readonly searches$ = new BehaviorSubject<SavedSearch[]>(this.load());
  constructor(private storage: LocalStorageService) {}

  isReference(value: string) {
    return value.replace(/^-/, '').startsWith(ID_PREFIX) || /^-?saved:/i.test(value);
  }
  find(value: string) {
    const text = value.replace(/^-/, '');
    return text.startsWith(ID_PREFIX)
      ? this.searches$.value.find(search => search.id === text.slice(ID_PREFIX.length))
      : this.searches$.value.find(search => search.prefix === text.slice('saved:'.length).toLowerCase());
  }
  referenceText(value: string) {
    const saved = this.find(value);
    return saved ? `${value.startsWith('-') ? '-' : ''}saved:${saved.prefix}` : value;
  }
  label(value: string) {
    const saved = this.find(value);
    return saved ? `${value.startsWith('-') ? 'NOT ' : ''}${saved.name} · saved:${saved.prefix}` : 'Missing saved search';
  }
  normalizeReference(value: string) {
    if(!this.isReference(value)) return value;
    const saved = this.find(value);
    return saved ? (value.startsWith('-') ? '-' : '') + savedSearchTag(saved.id) : value;
  }

  /** Expand snapshots before any predicates reach Hydrus or ComfyUI. */
  expand(tags: HydrusSearchTags): HydrusSearchTags {
    const term = (tag: HydrusSearchTag): HydrusSearchTags => {
      if(Array.isArray(tag)) {
        if(!tag.length) throw new Error('An OR group must contain at least one term.');
        const alternatives = tag.map(term);
        try { return anyImageSearch(alternatives); }
        catch { throw new Error('This OR combination is too complex. Use fewer alternatives or add the saved search using AND.'); }
      }
      if(!this.isReference(tag)) return [tag];
      if(tag.startsWith('-')) throw new Error('To exclude terms from a saved search, put the exclusions inside its saved query.');
      const saved = this.find(tag);
      if(!saved) throw new Error(`Saved search not found: ${tag.startsWith(ID_PREFIX) ? 'it may have been deleted' : tag}`);
      return cloneSavedQuery(saved.tags);
    };
    return tags.flatMap(term);
  }

  save(input: Omit<SavedSearch, 'id'> & {id?: string}): SavedSearch {
    const name = input.name.trim(), prefix = (input.prefix || savedSearchPrefix(name)).trim().toLowerCase();
    if(!name || name.length > 100) throw new Error('Enter a search name of 1–100 characters.');
    if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(prefix)) throw new Error('Use 1–64 letters, numbers, hyphens, or underscores for the shortcut prefix.');
    if(this.searches$.value.some(search => search.prefix === prefix && search.id !== input.id)) throw new Error(`saved:${prefix} is already in use. Edit that search or choose a different prefix.`);
    if(!validTags(input.tags)) throw new Error('This search has an invalid predicate structure.');
    if(input.context && !validContext(input.context)) throw new Error('This search has invalid sort or service options.');
    const saved: SavedSearch = {
      id: input.id ?? `search-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      name, prefix, tags: this.expand(input.tags),
      ...(input.context ? {context: {...input.context, sort: {...input.context.sort}}} : {})
    };
    this.store([...this.searches$.value.filter(search => search.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
    return saved;
  }
  remove(id: string) { this.store(this.searches$.value.filter(search => search.id !== id)); }
  private store(searches: SavedSearch[]) {
    this.storage.set(STORAGE_KEY, searches);
    this.searches$.next(searches);
  }
  private load(): SavedSearch[] {
    try {
      const stored = this.storage.get(STORAGE_KEY);
      if(!Array.isArray(stored)) return [];
      const ids = new Set<string>(), prefixes = new Set<string>();
      return stored.filter((search: any) => {
        if(!search || typeof search.id !== 'string' || !search.id || typeof search.name !== 'string' || !search.name.trim()
          || typeof search.prefix !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(search.prefix)
          || !validTags(search.tags) || (search.context && !validContext(search.context))) return false;
        const containsReference = (tag: HydrusSearchTag): boolean => typeof tag === 'string' ? this.isReference(tag) : tag.some(containsReference);
        if(search.tags.some(containsReference) || ids.has(search.id) || prefixes.has(search.prefix)) return false;
        ids.add(search.id); prefixes.add(search.prefix); return true;
      });
    } catch { return []; }
  }
}
