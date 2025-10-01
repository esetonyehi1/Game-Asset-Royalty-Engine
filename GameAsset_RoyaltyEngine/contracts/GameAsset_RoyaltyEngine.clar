;; Game Asset Royalty Engine
;; A smart contract for managing royalties on game assets with sales tracking

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-invalid-percentage (err u103))
(define-constant err-already-exists (err u104))
(define-constant err-insufficient-payment (err u105))
(define-constant err-transfer-failed (err u106))
(define-constant err-invalid-input (err u107))

;; Data Variables
(define-data-var platform-fee-percentage uint u250) ;; 2.5% (250 basis points)
(define-data-var next-asset-id uint u1)
(define-data-var next-sale-id uint u1)
(define-data-var total-royalties-paid uint u0)

;; Data Maps
(define-map assets
  { asset-id: uint }
  {
    creator: principal,
    name: (string-ascii 64),
    royalty-percentage: uint, ;; in basis points (100 = 1%)
    total-sales: uint,
    total-royalties-earned: uint,
    is-active: bool,
    created-at: uint
  }
)

(define-map asset-owners
  { asset-id: uint }
  { current-owner: principal }
)

(define-map sales
  { sale-id: uint }
  {
    asset-id: uint,
    seller: principal,
    buyer: principal,
    sale-price: uint,
    royalty-paid: uint,
    platform-fee-paid: uint,
    timestamp: uint
  }
)

(define-map creator-earnings
  { creator: principal }
  { total-earned: uint, pending-withdrawal: uint }
)

(define-map user-sales-count
  { user: principal }
  { count: uint }
)

;; Private Functions
(define-private (calculate-royalty (price uint) (percentage uint))
  (/ (* price percentage) u10000)
)

(define-private (calculate-platform-fee (price uint))
  (calculate-royalty price (var-get platform-fee-percentage))
)

;; Read-Only Functions
(define-read-only (get-asset (asset-id uint))
  (map-get? assets { asset-id: asset-id })
)

(define-read-only (get-asset-owner (asset-id uint))
  (map-get? asset-owners { asset-id: asset-id })
)

(define-read-only (get-sale (sale-id uint))
  (map-get? sales { sale-id: sale-id })
)

(define-read-only (get-creator-earnings (creator principal))
  (default-to 
    { total-earned: u0, pending-withdrawal: u0 }
    (map-get? creator-earnings { creator: creator })
  )
)

(define-read-only (get-platform-fee)
  (ok (var-get platform-fee-percentage))
)

(define-read-only (get-total-royalties-paid)
  (ok (var-get total-royalties-paid))
)

(define-read-only (get-user-sales-count (user principal))
  (default-to 
    { count: u0 }
    (map-get? user-sales-count { user: user })
  )
)

(define-read-only (calculate-sale-breakdown (asset-id uint) (price uint))
  (let
    (
      (asset-data (unwrap! (get-asset asset-id) err-not-found))
      (royalty-amount (calculate-royalty price (get royalty-percentage asset-data)))
      (platform-fee (calculate-platform-fee price))
      (seller-proceeds (- (- price royalty-amount) platform-fee))
    )
    (ok {
      sale-price: price,
      royalty-amount: royalty-amount,
      platform-fee: platform-fee,
      seller-proceeds: seller-proceeds,
      creator: (get creator asset-data)
    })
  )
)

;; Public Functions

;; Create a new game asset
(define-public (create-asset (name (string-ascii 64)) (royalty-percentage uint))
  (let
    (
      (asset-id (var-get next-asset-id))
      (current-time (unwrap-panic (get-stacks-block-info? time u0)))
    )
    (asserts! (<= royalty-percentage u1000) err-invalid-percentage) ;; Max 10%
    (asserts! (> (len name) u0) err-invalid-input)
    
    (map-set assets
      { asset-id: asset-id }
      {
        creator: tx-sender,
        name: name,
        royalty-percentage: royalty-percentage,
        total-sales: u0,
        total-royalties-earned: u0,
        is-active: true,
        created-at: asset-id ;; Using asset-id as timestamp alternative
      }
    )
    
    (map-set asset-owners
      { asset-id: asset-id }
      { current-owner: tx-sender }
    )
    
    (var-set next-asset-id (+ asset-id u1))
    (ok asset-id)
  )
)

;; Execute a sale with automatic royalty distribution
(define-public (execute-sale (asset-id uint) (buyer principal) (price uint))
  (let
    (
      (asset-data (unwrap! (get-asset asset-id) err-not-found))
      (owner-data (unwrap! (get-asset-owner asset-id) err-not-found))
      (seller (get current-owner owner-data))
      (creator (get creator asset-data))
      (royalty-amount (calculate-royalty price (get royalty-percentage asset-data)))
      (platform-fee (calculate-platform-fee price))
      (seller-proceeds (- (- price royalty-amount) platform-fee))
      (sale-id (var-get next-sale-id))
      (creator-earnings-data (get-creator-earnings creator))
      (seller-count (get count (get-user-sales-count seller)))
    )
    (asserts! (is-eq tx-sender seller) err-unauthorized)
    (asserts! (get is-active asset-data) err-not-found)
    (asserts! (>= price (+ royalty-amount platform-fee)) err-insufficient-payment)
    
    ;; Transfer payment from buyer
    (try! (stx-transfer? price buyer (as-contract tx-sender)))
    
    ;; Pay royalty to creator
    (if (> royalty-amount u0)
      (try! (as-contract (stx-transfer? royalty-amount tx-sender creator)))
      true
    )
    
    ;; Pay seller
    (try! (as-contract (stx-transfer? seller-proceeds tx-sender seller)))
    
    ;; Update asset data
    (map-set assets
      { asset-id: asset-id }
      (merge asset-data {
        total-sales: (+ (get total-sales asset-data) u1),
        total-royalties-earned: (+ (get total-royalties-earned asset-data) royalty-amount)
      })
    )
    
    ;; Update owner
    (map-set asset-owners
      { asset-id: asset-id }
      { current-owner: buyer }
    )
    
    ;; Update creator earnings
    (map-set creator-earnings
      { creator: creator }
      {
        total-earned: (+ (get total-earned creator-earnings-data) royalty-amount),
        pending-withdrawal: (+ (get pending-withdrawal creator-earnings-data) royalty-amount)
      }
    )
    
    ;; Update seller sales count
    (map-set user-sales-count
      { user: seller }
      { count: (+ seller-count u1) }
    )
    
    ;; Record sale
    (map-set sales
      { sale-id: sale-id }
      {
        asset-id: asset-id,
        seller: seller,
        buyer: buyer,
        sale-price: price,
        royalty-paid: royalty-amount,
        platform-fee-paid: platform-fee,
        timestamp: sale-id ;; Using sale-id as timestamp alternative
      }
    )
    
    ;; Update global stats
    (var-set total-royalties-paid (+ (var-get total-royalties-paid) royalty-amount))
    (var-set next-sale-id (+ sale-id u1))
    
    (ok sale-id)
  )
)

;; Transfer asset ownership (without payment)
(define-public (transfer-asset (asset-id uint) (recipient principal))
  (let
    (
      (owner-data (unwrap! (get-asset-owner asset-id) err-not-found))
      (asset-data (unwrap! (get-asset asset-id) err-not-found))
    )
    (asserts! (is-eq tx-sender (get current-owner owner-data)) err-unauthorized)
    (asserts! (get is-active asset-data) err-not-found)
    
    (map-set asset-owners
      { asset-id: asset-id }
      { current-owner: recipient }
    )
    
    (ok true)
  )
)

;; Update royalty percentage (creator only)
(define-public (update-royalty-percentage (asset-id uint) (new-percentage uint))
  (let
    (
      (asset-data (unwrap! (get-asset asset-id) err-not-found))
    )
    (asserts! (is-eq tx-sender (get creator asset-data)) err-unauthorized)
    (asserts! (<= new-percentage u1000) err-invalid-percentage)
    
    (map-set assets
      { asset-id: asset-id }
      (merge asset-data { royalty-percentage: new-percentage })
    )
    
    (ok true)
  )
)

;; Deactivate asset (creator only)
(define-public (deactivate-asset (asset-id uint))
  (let
    (
      (asset-data (unwrap! (get-asset asset-id) err-not-found))
    )
    (asserts! (is-eq tx-sender (get creator asset-data)) err-unauthorized)
    
    (map-set assets
      { asset-id: asset-id }
      (merge asset-data { is-active: false })
    )
    
    (ok true)
  )
)

;; Withdraw pending royalties (creator only)
(define-public (withdraw-royalties)
  (let
    (
      (earnings-data (get-creator-earnings tx-sender))
      (amount (get pending-withdrawal earnings-data))
    )
    (asserts! (> amount u0) err-insufficient-payment)
    
    (try! (as-contract (stx-transfer? amount tx-sender tx-sender)))
    
    (map-set creator-earnings
      { creator: tx-sender }
      {
        total-earned: (get total-earned earnings-data),
        pending-withdrawal: u0
      }
    )
    
    (ok amount)
  )
)

;; Admin function to update platform fee
(define-public (set-platform-fee (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (asserts! (<= new-fee u1000) err-invalid-percentage) ;; Max 10%
    (var-set platform-fee-percentage new-fee)
    (ok true)
  )
)