import { useQueryClient } from '@tanstack/react-query';
import { reloadGroups } from '../../services/groupService';
import { useLiveEvent, useLiveReconnect } from '../live';

/** While a groups page is open: any change, or a connection that was away, loads all of it again. */
export function useGroupsLive() {
  const client = useQueryClient();
  const reload = () => void reloadGroups(client);
  useLiveEvent('group:changed', reload);
  useLiveReconnect(reload);
}
