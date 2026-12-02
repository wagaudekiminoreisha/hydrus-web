import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { HydrusSearchTag, HydrusSearchTags } from '../hydrus-tags';
import { cloneSavedQuery, SavedSearch, SavedSearchContext, SavedSearchesService } from '../saved-searches.service';
import { parseSelectionGroupSearchTag, SelectionGroupsService } from '../selection-groups.service';

export interface SavedSearchesDialogData {tags: HydrusSearchTags; context: SavedSearchContext;}
export interface SavedSearchesDialogResult {action: 'load' | 'add'; search: SavedSearch;}

@Component({
  selector: 'app-saved-searches-dialog',
  templateUrl: './saved-searches-dialog.component.html',
  styleUrls: ['./saved-searches-dialog.component.scss']
})
export class SavedSearchesDialogComponent {
  name = '';
  prefix = '';
  tags = cloneSavedQuery(this.data.tags);
  context = this.data.context;
  rememberContext = true;
  editingID?: string;
  message = '';
  error = '';
  constructor(
    @Inject(MAT_DIALOG_DATA) public data: SavedSearchesDialogData,
    public saved: SavedSearchesService,
    private ref: MatDialogRef<SavedSearchesDialogComponent, SavedSearchesDialogResult>,
    private groups: SelectionGroupsService
  ) {}
  edit(search: SavedSearch) {
    this.editingID = search.id; this.name = search.name; this.prefix = search.prefix;
    this.tags = cloneSavedQuery(search.tags); this.context = search.context ?? this.data.context;
    this.rememberContext = !!search.context; this.message = ''; this.error = '';
  }
  newSearch() {
    this.editingID = undefined; this.name = ''; this.prefix = ''; this.tags = cloneSavedQuery(this.data.tags);
    this.context = this.data.context; this.rememberContext = true; this.message = ''; this.error = '';
  }
  save() {
    try {
      const search = this.saved.save({id: this.editingID, name: this.name, prefix: this.prefix, tags: this.tags,
        ...(this.rememberContext ? {context: this.context} : {})});
      this.edit(search); this.message = `Saved as saved:${search.prefix}`;
    } catch(error) { this.error = error instanceof Error ? error.message : 'Could not save this search on this device.'; }
  }
  remove(search: SavedSearch) {
    try { this.saved.remove(search.id); if(this.editingID === search.id) this.newSearch(); this.message = `Deleted ${search.name}`; }
    catch { this.error = 'Could not delete the saved search.'; }
  }
  use(search: SavedSearch, action: 'load' | 'add') { this.ref.close({action, search}); }
  summary(tags: HydrusSearchTags): string {
    const label = (tag: HydrusSearchTag): string => {
      if(Array.isArray(tag)) return `(${tag.map(label).join(' OR ')})`;
      if(this.saved.isReference(tag)) return this.saved.label(tag);
      const group = parseSelectionGroupSearchTag(tag);
      if(group) return `${group.excluded ? 'NOT ' : ''}Selection group: ${this.groups.groups().find(item => item.id === group.groupID)?.name ?? 'Deleted group'}`;
      return tag;
    };
    return tags.length ? tags.map(label).join(' AND ') : 'All files';
  }
}
