export const SAMPLE_SNIPPETS = {
  sql: {
    label: 'ERP SQL Stored Procedure',
    language: 'sql',
    main: `CREATE PROCEDURE dbo.usp_GetCustomerOrders
    @CUSTOMER VARCHAR(20),
    @FROMDATE DATE = NULL,
    @ERRORCODE INT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;

    -- Initialize error code
    SET @ERRORCODE = 0

    IF @CUSTOMER IS NULL OR LTRIM(RTRIM(@CUSTOMER)) = ''
    BEGIN
        SET @ERRORCODE = 1001
        RETURN
    END

    SELECT
        o.XOBORDNO,
        o.XOBDATE,
        o.XOBCUSTCD,
        o.XOBNETAMT
    FROM XORDDTL o
    INNER JOIN XCUSTMST c ON c.XCMCUSTCD = o.XOBCUSTCD
    WHERE o.XOBCUSTCD = @CUSTOMER
    ORDER BY o.XOBDATE DESC;
END
`,
    production: `CREATE PROCEDURE dbo.usp_GetCustomerOrders
    @CUSTOMER VARCHAR(20),
    @FROMDATE DATE = NULL,
    @ERRORCODE INT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;

    -- Initialize error code
    SET @ERRORCODE = 1

    IF @CUSTOMER IS NULL OR LTRIM(RTRIM(@CUSTOMER)) = ''
    BEGIN
        SET @ERRORCODE = 1001
        RETURN
    END

    SELECT
        o.XOBORDNO,
        o.XOBDATE,
        o.XOBCUSTCD,
        o.XOBNETAMT,
        o.XOBSTATUS
    FROM XORDDTL o WITH (NOLOCK)
    INNER JOIN XCUSTMST c WITH (NOLOCK) ON c.XCMCUSTCD = o.XOBCUSTCD
    WHERE o.XOBCUSTCD = @CUSTOMER
      AND o.XOBSTATUS = 'A'
      AND (@FROMDATE IS NULL OR o.XOBDATE >= @FROMDATE)
    ORDER BY o.XOBDATE DESC;
END
`
  },
  'angular-ts': {
    label: 'Angular TypeScript Component',
    language: 'angular-ts',
    main: `import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-order-summary',
  templateUrl: './order-summary.component.html',
  styleUrls: ['./order-summary.component.scss']
})
export class OrderSummaryComponent {
  @Input() customerCode = '';
  statusFilter = 'ALL';
  isLoading = false;

  loadOrders(): void {
    this.isLoading = true;
    console.log('Loading orders for', this.customerCode);
  }
}
`,
    production: `import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-order-summary',
  templateUrl: './order-summary.component.html',
  styleUrls: ['./order-summary.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrderSummaryComponent {
  @Input() customerCode = '';
  statusFilter = 'ACTIVE';
  isLoading = false;
  retryCount = 0;

  loadOrders(): void {
    this.isLoading = true;
    this.retryCount = 0;
  }
}
`
  },
  'angular-html': {
    label: 'Angular HTML Template',
    language: 'angular-html',
    main: `<section class="order-panel">
  <header class="order-header">
    <h2>Customer Orders: {{ customerCode }}</h2>
  </header>
  <table class="order-table">
    <tr *ngFor="let row of orders">
      <td>{{ row.orderNo }}</td>
      <td>{{ row.netAmount }}</td>
    </tr>
  </table>
</section>
`,
    production: `<section class="order-panel">
  <header class="order-header">
    <h2>Customer Orders: {{ customerCode }}</h2>
    <button type="button" (click)="refreshOrders()" [disabled]="isLoading">
      Refresh
    </button>
  </header>
  <table class="order-table">
    <tr *ngFor="let row of orders; trackBy: trackByOrderNo">
      <td>{{ row.orderNo }}</td>
      <td>{{ row.netAmount | currency:'INR' }}</td>
      <td>{{ row.status }}</td>
    </tr>
  </table>
</section>
`
  },
  csharp: {
    label: 'C# ERP Tax Service',
    language: 'csharp',
    main: `namespace Erp.Billing.Services
{
    public class TaxCalculator
    {
        public decimal ComputeGst(decimal baseAmount)
        {
            const decimal rate = 0.18m;
            return baseAmount * rate;
        }
    }
}
`,
    production: `namespace Erp.Billing.Services
{
    public class TaxCalculator
    {
        public decimal ComputeGst(decimal baseAmount, bool isExempt = false)
        {
            if (isExempt || baseAmount <= 0m)
            {
                return 0m;
            }
            const decimal rate = 0.18m;
            return Math.Round(baseAmount * rate, 2, MidpointRounding.AwayFromZero);
        }
    }
}
`
  }
};
