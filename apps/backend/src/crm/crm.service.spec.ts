import { CrmService } from './crm.service';

describe('CrmService', () => {
  const mockPrisma = {
    customer: {
      findMany: jest.fn(),
    },
  };
  const service = new CrmService(mockPrisma as never, { log: jest.fn() } as never);

  it('detects duplicates only by verified email or normalized phone, never by name', async () => {
    mockPrisma.customer.findMany.mockResolvedValue([
      { id: '1', name: 'John Doe', email: 'john@example.com', phone: '+15551112222', createdAt: new Date() },
      { id: '2', name: 'Johnny D', email: 'JOHN@example.com', phone: null, createdAt: new Date() },
      { id: '3', name: 'John Doe', email: 'other@example.com', phone: '+19998887777', createdAt: new Date() },
    ]);

    const groups = await service.findDuplicates('org-1');
    expect(groups).toHaveLength(1);
    expect(groups[0].matchType).toBe('EMAIL');
    expect(groups[0].customers.map((c) => c.id)).toEqual(['1', '2']);
  });
});
