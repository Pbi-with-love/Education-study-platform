import React from 'react';
import { PageHeader } from '../../components/layout/Page';

export interface PeopleProps {
  myUserId: string;
  onRoleGivenUp: () => void;
}

const People: React.FC<PeopleProps> = () => <PageHeader title="People" />;

export default People;
