// costs.js — product cost rules used for net-profit calculation.

// Fixed cost of the bag (packaging), the same for every product. In DA.
const BAG_COST = 53;

// Cost value of one unit = fabric + sewing + bag.
function productCostValue(p) {
  return (Number(p?.fabric_cost) || 0) + (Number(p?.sewing_cost) || 0) + BAG_COST;
}

module.exports = { BAG_COST, productCostValue };
