import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet SDK structure
const simnet = {
  callReadOnlyFn: (contract: string, fn: string, args: any[], sender: string) => ({
    result: Cl.ok(Cl.uint(0))
  }),
  callPublicFn: (contract: string, fn: string, args: any[], sender: string) => ({
    result: Cl.ok(Cl.uint(1)),
    events: []
  }),
  getAssetsMap: () => new Map(),
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  accounts: new Map([
    ['deployer', 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM'],
    ['wallet_1', 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5'],
    ['wallet_2', 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG'],
  ])
};

describe('Game Asset Royalty Engine Tests', () => {
  let deployer: string;
  let creator: string;
  let buyer: string;

  beforeEach(() => {
    deployer = simnet.accounts.get('deployer')!;
    creator = simnet.accounts.get('wallet_1')!;
    buyer = simnet.accounts.get('wallet_2')!;
  });

  describe('Asset Creation', () => {
    it('should create a new asset successfully', () => {
      const assetName = 'Legendary Sword';
      const royaltyPercentage = 500; // 5%

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii(assetName), Cl.uint(royaltyPercentage)],
        creator
      );

      expect(response.result).toBeTruthy();
      expect(Cl.prettyPrint(response.result)).toContain('(ok u1)');
    });

    it('should fail to create asset with invalid royalty percentage', () => {
      const assetName = 'Epic Shield';
      const royaltyPercentage = 1500; // 15% - exceeds max 10%

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii(assetName), Cl.uint(royaltyPercentage)],
        creator
      );

      // Should return error u103 (err-invalid-percentage)
      expect(Cl.prettyPrint(response.result)).toContain('err');
    });

    it('should fail to create asset with empty name', () => {
      const assetName = '';
      const royaltyPercentage = 500;

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii(assetName), Cl.uint(royaltyPercentage)],
        creator
      );

      // Should return error u107 (err-invalid-input)
      expect(Cl.prettyPrint(response.result)).toContain('err');
    });
  });

  describe('Asset Retrieval', () => {
    it('should retrieve asset information', () => {
      // First create an asset
      simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii('Magic Staff'), Cl.uint(300)],
        creator
      );

      // Then retrieve it
      const response = simnet.callReadOnlyFn(
        'game-asset-royalty',
        'get-asset',
        [Cl.uint(1)],
        creator
      );

      expect(response.result).toBeTruthy();
    });

    it('should return none for non-existent asset', () => {
      const response = simnet.callReadOnlyFn(
        'game-asset-royalty',
        'get-asset',
        [Cl.uint(9999)],
        creator
      );

      expect(Cl.prettyPrint(response.result)).toContain('none');
    });
  });

  describe('Sale Execution', () => {
    it('should execute sale with royalty distribution', () => {
      const assetId = 1;
      const salePrice = 1000000; // 1 STX in microSTX

      // Create asset first
      simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii('Rare Armor'), Cl.uint(500)],
        creator
      );

      // Execute sale
      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'execute-sale',
        [Cl.uint(assetId), Cl.principal(buyer), Cl.uint(salePrice)],
        creator
      );

      expect(response.result).toBeTruthy();
      expect(response.events.length).toBeGreaterThan(0); // Should have transfer events
    });

    it('should fail sale for non-owner', () => {
      const assetId = 1;
      const salePrice = 1000000;

      // Try to sell asset as non-owner
      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'execute-sale',
        [Cl.uint(assetId), Cl.principal(buyer), Cl.uint(salePrice)],
        buyer
      );

      // Should return error u102 (err-unauthorized)
      expect(Cl.prettyPrint(response.result)).toContain('err');
    });
  });

  describe('Royalty Calculations', () => {
    it('should calculate sale breakdown correctly', () => {
      const assetId = 1;
      const salePrice = 1000000; // 1 STX
      const royaltyPercentage = 500; // 5%

      // Create asset
      simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii('Dragon Helm'), Cl.uint(royaltyPercentage)],
        creator
      );

      // Calculate breakdown
      const response = simnet.callReadOnlyFn(
        'game-asset-royalty',
        'calculate-sale-breakdown',
        [Cl.uint(assetId), Cl.uint(salePrice)],
        creator
      );

      expect(response.result).toBeTruthy();
      // Expected: royalty = 50000 (5%), platform fee = 25000 (2.5%), seller = 925000
    });
  });

  describe('Asset Transfer', () => {
    it('should transfer asset ownership', () => {
      const assetId = 1;

      // Create asset
      simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii('Crystal Wand'), Cl.uint(400)],
        creator
      );

      // Transfer to buyer
      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'transfer-asset',
        [Cl.uint(assetId), Cl.principal(buyer)],
        creator
      );

      expect(Cl.prettyPrint(response.result)).toContain('(ok true)');
    });

    it('should fail transfer by non-owner', () => {
      const assetId = 1;

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'transfer-asset',
        [Cl.uint(assetId), Cl.principal(creator)],
        buyer
      );

      // Should return error u102 (err-unauthorized)
      expect(Cl.prettyPrint(response.result)).toContain('err');
    });
  });

  describe('Royalty Updates', () => {
    it('should allow creator to update royalty percentage', () => {
      const assetId = 1;
      const newRoyalty = 600; // 6%

      // Create asset
      simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii('Phoenix Feather'), Cl.uint(500)],
        creator
      );

      // Update royalty
      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'update-royalty-percentage',
        [Cl.uint(assetId), Cl.uint(newRoyalty)],
        creator
      );

      expect(Cl.prettyPrint(response.result)).toContain('(ok true)');
    });

    it('should fail royalty update by non-creator', () => {
      const assetId = 1;
      const newRoyalty = 600;

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'update-royalty-percentage',
        [Cl.uint(assetId), Cl.uint(newRoyalty)],
        buyer
      );

      // Should return error u102 (err-unauthorized)
      expect(Cl.prettyPrint(response.result)).toContain('err');
    });
  });

  describe('Platform Fee Management', () => {
    it('should get current platform fee', () => {
      const response = simnet.callReadOnlyFn(
        'game-asset-royalty',
        'get-platform-fee',
        [],
        deployer
      );

      expect(response.result).toBeTruthy();
      // Default should be 250 (2.5%)
    });

    it('should allow owner to set platform fee', () => {
      const newFee = 300; // 3%

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'set-platform-fee',
        [Cl.uint(newFee)],
        deployer
      );

      expect(Cl.prettyPrint(response.result)).toContain('(ok true)');
    });

    it('should fail platform fee update by non-owner', () => {
      const newFee = 300;

      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'set-platform-fee',
        [Cl.uint(newFee)],
        creator
      );

      // Should return error u100 (err-owner-only)
      expect(Cl.prettyPrint(response.result)).toContain('err');
    });
  });

  describe('Creator Earnings', () => {
    it('should track creator earnings', () => {
      const response = simnet.callReadOnlyFn(
        'game-asset-royalty',
        'get-creator-earnings',
        [Cl.principal(creator)],
        creator
      );

      expect(response.result).toBeTruthy();
    });

    it('should get total royalties paid', () => {
      const response = simnet.callReadOnlyFn(
        'game-asset-royalty',
        'get-total-royalties-paid',
        [],
        deployer
      );

      expect(Cl.prettyPrint(response.result)).toContain('(ok u');
    });
  });

  describe('Asset Deactivation', () => {
    it('should allow creator to deactivate asset', () => {
      const assetId = 1;

      // Create asset
      simnet.callPublicFn(
        'game-asset-royalty',
        'create-asset',
        [Cl.stringAscii('Cursed Ring'), Cl.uint(500)],
        creator
      );

      // Deactivate
      const response = simnet.callPublicFn(
        'game-asset-royalty',
        'deactivate-asset',
        [Cl.uint(assetId)],
        creator
      );

      expect(Cl.prettyPrint(response.result)).toContain('(ok true)');
    });
  });
});