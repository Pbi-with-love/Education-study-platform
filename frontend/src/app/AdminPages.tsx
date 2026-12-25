// Entry of the admin chunk: loaded with React.lazy, for admins only.
import React, { useCallback } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Page } from '../components/layout/Page';
import { AdminNav } from '../features/admin';
import Log from '../pages/admin/Log';
import People from '../pages/admin/People';
import Reports from '../pages/admin/Reports';
import Rooms from '../pages/admin/Rooms';
import { useSession } from './session';

const AdminPages: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { currentUser, dropAdminRole } = useSession();

  const handleRoleGivenUp = useCallback(() => {
    if (currentUser) dropAdminRole(currentUser.id);
    void navigate('/explore');
    toast('You are no longer an admin.');
  }, [currentUser, dropAdminRole, navigate]);

  const content = matchPath('/admin/people', pathname) ? (
    <People myUserId={currentUser?.id ?? ''} onRoleGivenUp={handleRoleGivenUp} />
  ) : matchPath('/admin/rooms', pathname) ? (
    <Rooms />
  ) : matchPath('/admin/log', pathname) ? (
    <Log />
  ) : (
    <Reports />
  );

  return (
    <Page>
      <AdminNav />
      {content}
    </Page>
  );
};

export default AdminPages;
