import React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Room } from '@nexus/contracts';
import { PageHeader } from '../../components/layout/Page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  CLOSE_ROOM,
  CloseRoomDialog,
  ListFrame,
  RoomList,
  SearchField,
  useAdminCommand,
  useDialogTarget,
  useListParams,
} from '../../features/admin';
import { Pager } from '../../features/explore';
import { adminRoomsQueryOptions, closeRoomAsAdmin } from '../../services/adminService';

const Rooms: React.FC = () => {
  const [params, setList] = useListParams();
  const status = params.get('status') === 'closed' ? 'closed' : 'active';
  const q = (params.get('q') ?? '').slice(0, 100);
  const requested = Number(params.get('page'));
  const page = Number.isInteger(requested) && requested >= 1 && requested <= 100 ? requested : 1;

  const query = useQuery(adminRoomsQueryOptions(status, q, page));
  const rooms = query.data?.rooms ?? [];
  const run = useAdminCommand();
  const closing = useDialogTarget<Room>();

  // A new choice or word starts at the first page again.
  const show = (next: { status?: string; q?: string; page?: number }, replace = false) => {
    const values = { status, q, page: 1, ...next };
    setList(
      {
        status: values.status === 'active' ? undefined : values.status,
        q: values.q,
        page: values.page > 1 ? String(values.page) : undefined,
      },
      replace,
    );
  };

  return (
    <>
      <PageHeader title="Rooms" />
      <Tabs value={status} onValueChange={(value) => show({ status: value })}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <TabsList className="w-full sm:w-auto" aria-label="Which rooms">
            <TabsTrigger value="active" className="px-3 sm:px-4">Active</TabsTrigger>
            <TabsTrigger value="closed" className="px-3 sm:px-4">Closed</TabsTrigger>
          </TabsList>
          <SearchField label="Search by title" value={q} maxLength={100} onSearch={(word) => show({ q: word }, true)} />
        </div>
        <TabsContent value={status} className="mt-4">
          <ListFrame query={query} isEmpty={rooms.length === 0} empty="No rooms found.">
            <RoomList rooms={rooms} onClose={closing.show} />
          </ListFrame>
          {query.data && (
            <Pager page={page} hasNext={query.data.hasMore} onPageChange={(next) => show({ page: next })} />
          )}
        </TabsContent>
      </Tabs>
      <CloseRoomDialog
        open={closing.open}
        room={closing.target}
        onClose={closing.close}
        onAfterCloseFocus={closing.restoreFocus}
        onSubmit={(roomId, reason) => run(() => closeRoomAsAdmin(roomId, reason), CLOSE_ROOM)}
      />
    </>
  );
};

export default Rooms;
